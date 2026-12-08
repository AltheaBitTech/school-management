import { AuthenticatedUser } from '../../auth/types/authenticated-user.types';
import { AssistantSourceRef } from '../knowledge/knowledge-retrieval.service';

export interface AssistantToolContext {
  user: AuthenticatedUser;
  permissions: string[];
  activeRoleCode: string;
}

export interface AssistantToolResult {
  /** Text returned to Claude as the tool_result content. */
  content: string;
  /** Sources to show the user as citations. */
  sources?: AssistantSourceRef[];
}

export interface AssistantToolDefinition<TInput = Record<string, unknown>> {
  name: string;
  description: string;
  /** Short status line shown in the chat while the tool runs. */
  statusLabel: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties: false;
  };
  /** Every listed permission is required (AND), as in @RequirePermissions. */
  requiredPermissions: string[];
  /** Extra deployment switch, e.g. the attendance feature flag. */
  isEnabled?: () => boolean;
  /** Validates and normalizes raw model input; throws ToolInputError when invalid. */
  parseInput(raw: unknown): TInput;
  run(context: AssistantToolContext, input: TInput): Promise<AssistantToolResult>;
}

export class ToolInputError extends Error {}
export class ToolPermissionError extends Error {}
