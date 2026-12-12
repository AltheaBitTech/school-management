import Anthropic from '@anthropic-ai/sdk';
import { AssistantToolDefinition } from '../tools/assistant-tool.types';

/**
 * Conversation history is kept in the Anthropic content-block shape (text / tool_use /
 * tool_result, plus Claude's thinking blocks). That is what AssistantMessage.content
 * stores; other providers convert to and from it at the edge.
 */
export type LlmMessage = Anthropic.Beta.BetaMessageParam;
export type LlmContentBlock = Anthropic.Beta.BetaContentBlockParam;

export interface LlmToolDefinition {
  name: string;
  description: string;
  inputSchema: AssistantToolDefinition['inputSchema'];
}

export interface LlmRoundRequest {
  /** Stable system prompt (cacheable). */
  system: string;
  /** Per-user context (organization, role, terminology, date). */
  userContext: string;
  tools: LlmToolDefinition[];
  messages: LlmMessage[];
  /** Final round: the model must answer without calling tools. */
  forceAnswer: boolean;
}

export type LlmStopReason = 'tool_use' | 'end_turn' | 'max_tokens' | 'refusal';

export interface LlmToolUse {
  id: string;
  name: string;
  input: unknown;
}

export interface LlmRoundResult {
  /** The assistant message content, as it is replayed in history. */
  content: LlmContentBlock[];
  text: string;
  toolUses: LlmToolUse[];
  stopReason: LlmStopReason;
  usage: { input: number; output: number; cacheRead: number };
}

export type LlmRoundEvent =
  | { type: 'text_delta'; text: string }
  | { type: 'tool_use_start'; name: string }
  | { type: 'round_end'; result: LlmRoundResult };

/** One model round: streams text, then reports the full assistant message. */
export interface AssistantLlmProvider {
  streamRound(request: LlmRoundRequest, signal?: AbortSignal): AsyncGenerator<LlmRoundEvent>;
}

/** The configured model endpoint could not be reached or answered with an error. */
export class LlmUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LlmUnavailableError';
  }
}

export const ASSISTANT_LLM_PROVIDER = Symbol('ASSISTANT_LLM_PROVIDER');
