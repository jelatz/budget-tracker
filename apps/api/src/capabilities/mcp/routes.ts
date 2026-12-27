import { Hono, type Context } from 'hono';
import { hashSessionToken } from '../../core/auth/crypto';
import {
  isNonAccessToken,
  isOAuthAccessToken,
  type AuthenticatedSession,
  type SessionVerifier,
} from '../../core/auth/middleware';
import type { SyncRepository } from '../sync/repository';
import type { TransactionsRepository } from '../transactions/repository';
import {
  DEFAULT_MCP_PROTOCOL_VERSION,
  handleMcpRpcMessage,
  SUPPORTED_MCP_PROTOCOL_VERSIONS,
  type JsonRpcResponse,
} from './handler';
import {
  defaultPreviousSigningSecret,
  defaultSigningSecret,
  resolvePublicOrigin,
  verifyMcpAccessTokenBinding,
  type McpScope,
} from './oauth';

export const MAX_MCP_BATCH_SIZE = 20;

export interface McpRoutesDependencies {
  verifySessionTokenHash: SessionVerifier;
  transactionsRepo: TransactionsRepository;
  syncRepo: SyncRepository;
  getSigningSecrets?: () => string[];
  getPublicOrigin?: () => string | undefined;
  now?: () => Date;
}

function resolveDefaultSigningSecrets(): string[] {
  const primary = defaultSigningSecret();
  const previous = defaultPreviousSigningSecret();
  return previous && previous !== primary ? [primary, previous] : [primary];
}

async function authenticateMcpBearer(
  c: Context,
  deps: Pick<McpRoutesDependencies, 'verifySessionTokenHash' | 'getSigningSecrets'>,
): Promise<{ session: AuthenticatedSession; scopes: McpScope[] } | null> {
  const authHeader = c.req.header('authorization');
  if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token || isNonAccessToken(token) || !isOAuthAccessToken(token)) {
    return null;
  }
  const secrets = (deps.getSigningSecrets ?? resolveDefaultSigningSecrets)();
  const binding = verifyMcpAccessTokenBinding(token, secrets);
  if (!binding) {
    return null;
  }
  const session = await deps.verifySessionTokenHash(hashSessionToken(token));
  if (!session) {
    return null;
  }
  return { session, scopes: binding.scopes };
}

function unauthorizedMcpResponse(
  c: Context,
  configuredOrigin?: string,
): Response {
  const origin = resolvePublicOrigin(c, configuredOrigin);
  c.header(
    'WWW-Authenticate',
    `Bearer realm="budget-tracker", resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
  );
  return c.json(
    {
      error: 'unauthorized',
      error_description: 'Valid OAuth Bearer access token is required.',
    },
    401,
  );
}

export function createMcpRoutes(deps: McpRoutesDependencies) {
  return new Hono()
    .get('/mcp', async (c) => {
      const auth = await authenticateMcpBearer(c, deps);
      if (!auth) {
        return unauthorizedMcpResponse(c, deps.getPublicOrigin?.());
      }
      c.header('Allow', 'POST, DELETE, OPTIONS');
      return c.json(
        {
          error: 'method_not_allowed',
          message:
            'This stateless MCP endpoint handles JSON-RPC over POST /mcp; SSE GET streams are not used.',
        },
        405,
      );
    })
    .delete('/mcp', async (c) => {
      const auth = await authenticateMcpBearer(c, deps);
      if (!auth) {
        return unauthorizedMcpResponse(c, deps.getPublicOrigin?.());
      }
      return c.body(null, 204);
    })
    .post('/mcp', async (c) => {
      const auth = await authenticateMcpBearer(c, deps);
      if (!auth) {
        return unauthorizedMcpResponse(c, deps.getPublicOrigin?.());
      }

      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json(
          {
            jsonrpc: '2.0',
            id: null,
            error: {
              code: -32700,
              message: 'Parse error: request body must be valid JSON.',
            },
          },
          400,
        );
      }

      const requestedHeaderVersion = c.req.header('mcp-protocol-version')?.trim();
      const headerProtocolVersion =
        requestedHeaderVersion &&
        (SUPPORTED_MCP_PROTOCOL_VERSIONS as readonly string[]).includes(
          requestedHeaderVersion,
        )
          ? requestedHeaderVersion
          : DEFAULT_MCP_PROTOCOL_VERSION;
      c.header('MCP-Protocol-Version', headerProtocolVersion);

      const toolDeps = {
        userId: auth.session.user.id,
        transactionsRepo: deps.transactionsRepo,
        syncRepo: deps.syncRepo,
        scopes: auth.scopes,
        ...(deps.now ? { now: deps.now } : {}),
      };

      if (Array.isArray(rawBody)) {
        if (rawBody.length === 0) {
          return c.json(
            {
              jsonrpc: '2.0',
              id: null,
              error: {
                code: -32600,
                message: 'Invalid Request: batch array must not be empty.',
              },
            },
            400,
          );
        }
        if (rawBody.length > MAX_MCP_BATCH_SIZE) {
          return c.json(
            {
              jsonrpc: '2.0',
              id: null,
              error: {
                code: -32600,
                message: `Invalid Request: batch array exceeds maximum of ${MAX_MCP_BATCH_SIZE} requests.`,
              },
            },
            400,
          );
        }
        const responses: JsonRpcResponse[] = [];
        for (const entry of rawBody) {
          const res = await handleMcpRpcMessage(entry, toolDeps);
          if (res !== null) {
            responses.push(res);
          }
        }
        if (responses.length === 0) {
          return c.body(null, 202);
        }
        return c.json(responses, 200);
      }

      const response = await handleMcpRpcMessage(rawBody, toolDeps);
      if (response === null) {
        return c.body(null, 202);
      }
      return c.json(response, 200);
    });
}
