import { handleBudgetTool } from './budget-tools';
import { handleCreditCardTool } from './credit-card-tools';
import {
  filterMcpToolsByScopes,
  getRequiredMcpToolScope,
  MCP_TOOL_DEFINITIONS,
} from './definitions';
import { toolError } from './helpers';
import { handleObligationTool } from './obligation-tools';
import { handleReadTool } from './read-tools';
import { handleTransactionTool } from './transaction-tools';
import type {
  McpToolCallResult,
  McpToolDefinition,
  McpToolDependencies,
  McpToolHandlerContext,
} from './types';

export {
  filterMcpToolsByScopes,
  getRequiredMcpToolScope,
  MCP_TOOL_DEFINITIONS,
  type McpToolCallResult,
  type McpToolDefinition,
  type McpToolDependencies,
};

const HANDLERS = [
  handleReadTool,
  handleTransactionTool,
  handleObligationTool,
  handleCreditCardTool,
  handleBudgetTool,
] as const;

export async function executeMcpTool(
  toolName: string,
  rawArgs: unknown,
  deps: McpToolDependencies,
): Promise<McpToolCallResult> {
  const args = rawArgs ?? {};
  const getNow = deps.now ?? (() => new Date());

  const requiredScope = getRequiredMcpToolScope(toolName);
  if (!deps.scopes.includes(requiredScope)) {
    return toolError(
      `Insufficient OAuth scope: "${requiredScope}" is required for ${toolName}.`,
      {
        code: 'insufficient_scope',
        requiredScope,
      },
    );
  }
  const ctx: McpToolHandlerContext = {
    args,
    deps,
    canRead: deps.scopes.includes('budget:read'),
    getNow,
  };

  for (const handler of HANDLERS) {
    const result = await handler(toolName, ctx);
    if (result !== null) {
      return result;
    }
  }

  return toolError(`Unknown tool "${toolName}".`);
}
