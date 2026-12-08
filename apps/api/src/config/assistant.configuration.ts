import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, Min, ValidateIf } from 'class-validator';
import { parseBooleanEnv } from './features.configuration';

export const ASSISTANT_EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type AssistantEffort = (typeof ASSISTANT_EFFORT_LEVELS)[number];

export const DEFAULT_ASSISTANT_MODEL = 'claude-opus-5-5';
export const DEFAULT_ASSISTANT_EFFORT: AssistantEffort = 'medium';
export const DEFAULT_ASSISTANT_MAX_TOOL_ITERATIONS = 6;
export const DEFAULT_VOYAGE_MODEL = 'voyage-3.5';

function isAssistantEnabled(values: EnvironmentAssistantVariables): boolean {
  return parseBooleanEnv(values.FEATURE_ASSISTANT_ENABLED, false);
}

/**
 * The API keys are only required when the assistant is switched on, so existing
 * deployments keep booting without them.
 */
export class EnvironmentAssistantVariables {
  @IsOptional()
  @IsString()
  FEATURE_ASSISTANT_ENABLED?: string;

  @ValidateIf(isAssistantEnabled)
  @IsString()
  @IsNotEmpty({ message: 'ANTHROPIC_API_KEY is required when FEATURE_ASSISTANT_ENABLED=true' })
  ANTHROPIC_API_KEY?: string;

  @ValidateIf(isAssistantEnabled)
  @IsString()
  @IsNotEmpty({ message: 'VOYAGE_API_KEY is required when FEATURE_ASSISTANT_ENABLED=true' })
  VOYAGE_API_KEY?: string;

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
  },
});
