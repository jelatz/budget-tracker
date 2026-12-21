import type { SyncRepository } from '../../sync/repository';
import type { TransactionsRepository } from '../../transactions/repository';
import type { McpScope } from '../oauth';

export interface McpToolDependencies {
  userId: string;
  transactionsRepo: TransactionsRepository;
  syncRepo: SyncRepository;
  scopes: readonly McpScope[];
  now?: () => Date;
}

export interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
}

export interface McpToolCallResult {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export interface McpToolHandlerContext {
  args: unknown;
  deps: McpToolDependencies;
  canRead: boolean;
  getNow: () => Date;
}
