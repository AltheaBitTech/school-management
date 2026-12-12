import Anthropic from '@anthropic-ai/sdk';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ASSISTANT_CONFIG_KEY, AssistantConfig } from '../../config/assistant.configuration';
import { ANTHROPIC_CLIENT } from '../claude/claude-client.provider';
import { ASSISTANT_LIMITS } from '../constants/assistant.constants';
import {
  AssistantLlmProvider,
  LlmContentBlock,
  LlmRoundEvent,
  LlmRoundRequest,
  LlmStopReason,
} from './llm-provider';

const SERVER_SIDE_FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/** Claude Messages API (streaming). The production provider. */
@Injectable()
export class AnthropicLlmProvider implements AssistantLlmProvider {
  constructor(
    private readonly configService: ConfigService,
    @Inject(ANTHROPIC_CLIENT) private readonly client: Anthropic,
  ) {}

  async *streamRound(request: LlmRoundRequest, signal?: AbortSignal): AsyncGenerator<LlmRoundEvent> {
    const config = this.configService.get<AssistantConfig>(ASSISTANT_CONFIG_KEY);
    if (!config) {
      throw new Error('Assistant configuration is missing');
    }

    const stream = this.client.beta.messages.stream(
      {
        model: config.model,
        max_tokens: ASSISTANT_LIMITS.maxOutputTokens,
        thinking: { type: 'adaptive' },
        output_config: { effort: config.effort },
        betas: [SERVER_SIDE_FALLBACK_BETA],
        fallbacks: 'default',
        cache_control: { type: 'ephemeral' },
        system: [
          { type: 'text', text: request.system, cache_control: { type: 'ephemeral' } },
          { type: 'text', text: request.userContext },
        ],
        tools: request.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          input_schema: tool.inputSchema,
          // Streamed tool inputs arrive unbuffered; every input is re-validated by parseInput().
          eager_input_streaming: true,
        })),
        ...(request.forceAnswer ? { tool_choice: { type: 'none' as const } } : {}),
        messages: request.messages,
      },
      { signal },
    );

    for await (const event of stream) {
      if (event.type === 'content_block_start' && event.content_block.type === 'tool_use') {
        yield { type: 'tool_use_start', name: event.content_block.name };
      } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        yield { type: 'text_delta', text: event.delta.text };
      }
    }

    const message = await stream.finalMessage();
    yield {
      type: 'round_end',
      result: {
        content: message.content as unknown as LlmContentBlock[],
        text: message.content
          .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
          .map((block) => block.text)
          .join(''),
        toolUses: message.content
          .filter((block): block is Anthropic.Beta.BetaToolUseBlock => block.type === 'tool_use')
          .map((block) => ({ id: block.id, name: block.name, input: block.input })),
        stopReason: toStopReason(message.stop_reason),
        usage: {
          input: message.usage.input_tokens ?? 0,
          output: message.usage.output_tokens ?? 0,
          cacheRead: message.usage.cache_read_input_tokens ?? 0,
        },
      },
    };
  }
}

function toStopReason(reason: string | null): LlmStopReason {
  switch (reason) {
    case 'tool_use':
    case 'max_tokens':
    case 'refusal':
      return reason;
    default:
      return 'end_turn';
  }
}
