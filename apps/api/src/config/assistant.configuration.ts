import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUrl, Max, Min, ValidateIf } from 'class-validator';
import { parseBooleanEnv } from './features.configuration';

export const ASSISTANT_EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type AssistantEffort = (typeof ASSISTANT_EFFORT_LEVELS)[number];

export const DEFAULT_ASSISTANT_MODEL = 'claude-opus-5-5';
export const DEFAULT_ASSISTANT_EFFORT: AssistantEffort = 'medium';
export const DEFAULT_ASSISTANT_MAX_TOOL_ITERATIONS = 6;
export const DEFAULT_VOYAGE_MODEL = 'voyage-3.5';

export const ASSISTANT_LLM_PROVIDERS = ['anthropic', 'ollama'] as const;
export type AssistantLlmProviderName = (typeof ASSISTANT_LLM_PROVIDERS)[number];
export const ASSISTANT_EMBEDDING_PROVIDERS = ['voyage', 'ollama'] as const;
export type AssistantEmbeddingProviderName = (typeof ASSISTANT_EMBEDDING_PROVIDERS)[number];

export const DEFAULT_OLLAMA_BASE_URL = 'http://localhost:11434';
export const DEFAULT_OLLAMA_CHAT_MODEL = 'qwen3:8b';
export const DEFAULT_OLLAMA_EMBEDDING_MODEL = 'mxbai-embed-large';

function isAssistantEnabled(values: EnvironmentAssistantVariables): boolean {
  return parseBooleanEnv(values.FEATURE_ASSISTANT_ENABLED, false);
}

function needsAnthropicKey(values: EnvironmentAssistantVariables): boolean {
  return isAssistantEnabled(values) && parseLlmProvider(values.ASSISTANT_LLM_PROVIDER) === 'anthropic';
}

function needsVoyageKey(values: EnvironmentAssistantVariables): boolean {
  return isAssistantEnabled(values) && parseEmbeddingProvider(values.ASSISTANT_EMBEDDING_PROVIDER) === 'voyage';
}

function parseLlmProvider(value: string | undefined): AssistantLlmProviderName {
  return value?.trim().toLowerCase() === 'ollama' ? 'ollama' : 'anthropic';
}

function parseEmbeddingProvider(value: string | undefined): AssistantEmbeddingProviderName {
  return value?.trim().toLowerCase() === 'ollama' ? 'ollama' : 'voyage';
}

/**
 * The API keys are only required when the assistant is switched on and the matching
 * provider is selected, so existing deployments (and Ollama-only local setups) boot
 * without them.
 */
export class EnvironmentAssistantVariables {
  @IsOptional()
  @IsString()
  FEATURE_ASSISTANT_ENABLED?: string;

  @IsOptional()
  @IsIn(ASSISTANT_LLM_PROVIDERS)
  ASSISTANT_LLM_PROVIDER?: string;

  @IsOptional()
  @IsIn(ASSISTANT_EMBEDDING_PROVIDERS)
  ASSISTANT_EMBEDDING_PROVIDER?: string;

  @ValidateIf(needsAnthropicKey)
  @IsString()
  @IsNotEmpty({
    message: 'ANTHROPIC_API_KEY is required when FEATURE_ASSISTANT_ENABLED=true and ASSISTANT_LLM_PROVIDER=anthropic',
  })
  ANTHROPIC_API_KEY?: string;

  @ValidateIf(needsVoyageKey)
  @IsString()
  @IsNotEmpty({
    message: 'VOYAGE_API_KEY is required when FEATURE_ASSISTANT_ENABLED=true and ASSISTANT_EMBEDDING_PROVIDER=voyage',
  })
  VOYAGE_API_KEY?: string;

  @IsOptional()
  @IsUrl({ require_tld: false, protocols: ['http', 'https'] })
  OLLAMA_BASE_URL?: string;

  @IsOptional()
  @IsString()
  OLLAMA_CHAT_MODEL?: string;

  @IsOptional()
  @IsString()
  OLLAMA_EMBEDDING_MODEL?: string;

  @IsOptional()
  @IsString()
  ASSISTANT_MODEL?: string;

  @IsOptional()
  @IsIn(ASSISTANT_EFFORT_LEVELS)
  ASSISTANT_EFFORT?: AssistantEffort;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  ASSISTANT_MAX_TOOL_ITERATIONS?: number;
}

export const ASSISTANT_CONFIG_KEY = 'assistant';

export interface AssistantConfig {
  enabled: boolean;
  anthropicApiKey?: string;
  voyageApiKey?: string;
  model: string;
  effort: AssistantEffort;
  maxToolIterations: number;
  voyageModel: string;
  llmProvider: AssistantLlmProviderName;
  embeddingProvider: AssistantEmbeddingProviderName;
  ollamaBaseUrl: string;
  ollamaChatModel: string;
  ollamaEmbeddingModel: string;
}

function parseEffort(value: string | undefined): AssistantEffort {
  return (ASSISTANT_EFFORT_LEVELS as readonly string[]).includes(value ?? '')
    ? (value as AssistantEffort)
    : DEFAULT_ASSISTANT_EFFORT;
}

function parseIterations(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 12
    ? parsed
    : DEFAULT_ASSISTANT_MAX_TOOL_ITERATIONS;
}

export default (): { [ASSISTANT_CONFIG_KEY]: AssistantConfig } => ({
  [ASSISTANT_CONFIG_KEY]: {
    enabled: parseBooleanEnv(process.env.FEATURE_ASSISTANT_ENABLED, false),
    anthropicApiKey: process.env.ANTHROPIC_API_KEY || undefined,
    voyageApiKey: process.env.VOYAGE_API_KEY || undefined,
    model: process.env.ASSISTANT_MODEL?.trim() || DEFAULT_ASSISTANT_MODEL,
    effort: parseEffort(process.env.ASSISTANT_EFFORT),
    maxToolIterations: parseIterations(process.env.ASSISTANT_MAX_TOOL_ITERATIONS),
    voyageModel: DEFAULT_VOYAGE_MODEL,
    llmProvider: parseLlmProvider(process.env.ASSISTANT_LLM_PROVIDER),
    embeddingProvider: parseEmbeddingProvider(process.env.ASSISTANT_EMBEDDING_PROVIDER),
    ollamaBaseUrl: (process.env.OLLAMA_BASE_URL?.trim() || DEFAULT_OLLAMA_BASE_URL).replace(/\/+$/, ''),
    ollamaChatModel: process.env.OLLAMA_CHAT_MODEL?.trim() || DEFAULT_OLLAMA_CHAT_MODEL,
    ollamaEmbeddingModel: process.env.OLLAMA_EMBEDDING_MODEL?.trim() || DEFAULT_OLLAMA_EMBEDDING_MODEL,
  },
});
