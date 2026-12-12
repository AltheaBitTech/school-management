import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { ASSISTANT_CONFIG_KEY, AssistantConfig } from '../../config/assistant.configuration';
import {
  AssistantLlmProvider,
  LlmContentBlock,
  LlmMessage,
  LlmRoundEvent,
  LlmRoundRequest,
  LlmToolUse,
  LlmUnavailableError,
} from './llm-provider';

/** Ollama's default context (2–4k tokens) cannot hold the system prompt, tools and history. */
const OLLAMA_CONTEXT_TOKENS = 16384;

interface OllamaToolCall {
  function: { name: string; arguments: Record<string, unknown> | string };
}

interface OllamaMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: OllamaToolCall[];
  tool_name?: string;
}

interface OllamaChatChunk {
  message?: { content?: string; tool_calls?: OllamaToolCall[] };
  done?: boolean;
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
  error?: string;
}

/**
 * Local Ollama (`POST /api/chat`, NDJSON stream). For local development and testing only:
 * a deployed API cannot reach a model on a developer's machine, and small local models
 * follow tool and source instructions less reliably than Claude.
 */
@Injectable()
export class OllamaLlmProvider implements AssistantLlmProvider {
  constructor(private readonly configService: ConfigService) {}

  async *streamRound(request: LlmRoundRequest, signal?: AbortSignal): AsyncGenerator<LlmRoundEvent> {
    const config = this.configService.get<AssistantConfig>(ASSISTANT_CONFIG_KEY);
    if (!config) {
      throw new Error('Assistant configuration is missing');
    }
    const url = `${config.ollamaBaseUrl}/api/chat`;

    const body = {
      model: config.ollamaChatModel,
      stream: true,
      think: false,
      options: { num_ctx: OLLAMA_CONTEXT_TOKENS },
      messages: [
        { role: 'system', content: request.system },
        { role: 'system', content: request.userContext },
        ...toOllamaMessages(request.messages),
      ],
      // No tool_choice in Ollama: the forced final round simply offers no tools.
      ...(request.forceAnswer
        ? {}
        : {
            tools: request.tools.map((tool) => ({
              type: 'function',
              function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
            })),
          }),
    };

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new LlmUnavailableError(`Ollama is not reachable at ${config.ollamaBaseUrl} (is \`ollama serve\` running?)`);
    }

    if (!response.ok || !response.body) {
      const detail = await response.text().catch(() => '');
      throw new LlmUnavailableError(`Ollama returned ${response.status}: ${detail.slice(0, 300)}`);
    }

    let text = '';
    const toolUses: LlmToolUse[] = [];
    let doneReason: string | undefined;
    const usage = { input: 0, output: 0, cacheRead: 0 };

    for await (const chunk of readNdjson(response.body)) {
      if (chunk.error) {
        throw new LlmUnavailableError(`Ollama error: ${chunk.error}`);
      }
      const delta = chunk.message?.content;
      if (delta) {
        text += delta;
        yield { type: 'text_delta', text: delta };
      }
      for (const call of chunk.message?.tool_calls ?? []) {
        const toolUse = { id: `ollama_${randomUUID()}`, name: call.function.name, input: parseArguments(call.function.arguments) };
        toolUses.push(toolUse);
        yield { type: 'tool_use_start', name: toolUse.name };
      }
      if (chunk.done) {
        doneReason = chunk.done_reason;
        usage.input = chunk.prompt_eval_count ?? 0;
        usage.output = chunk.eval_count ?? 0;
      }
    }

    const content: LlmContentBlock[] = [
      ...(text ? [{ type: 'text' as const, text }] : []),
      ...toolUses.map((use) => ({ type: 'tool_use' as const, id: use.id, name: use.name, input: use.input })),
    ];

    yield {
      type: 'round_end',
      result: {
        content,
        text,
        toolUses,
        stopReason: toolUses.length > 0 ? 'tool_use' : doneReason === 'length' ? 'max_tokens' : 'end_turn',
        usage,
      },
    };
  }
}

/**
 * Converts stored Anthropic-shaped history to Ollama chat messages. Thinking blocks are
 * dropped; tool_use becomes tool_calls; tool_result becomes a `tool` message.
 */
export function toOllamaMessages(messages: LlmMessage[]): OllamaMessage[] {
  const toolNames = new Map<string, string>();
  const out: OllamaMessage[] = [];

  for (const message of messages) {
    const blocks = message.content;
    if (typeof blocks === 'string') {
      out.push({ role: message.role, content: blocks });
      continue;
    }
    if (!blocks) continue;

    if (message.role === 'assistant') {
      let content = '';
      const toolCalls: OllamaToolCall[] = [];
      for (const block of blocks) {
        if (block.type === 'text') {
          content += block.text;
        } else if (block.type === 'tool_use') {
          toolNames.set(block.id, block.name);
          toolCalls.push({ function: { name: block.name, arguments: (block.input ?? {}) as Record<string, unknown> } });
        }
      }
      if (content || toolCalls.length > 0) {
        out.push({ role: 'assistant', content, ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}) });
      }
      continue;
    }

    let userText = '';
    for (const block of blocks) {
      if (block.type === 'tool_result') {
        const result = toolResultText(block.content);
        out.push({
          role: 'tool',
          tool_name: toolNames.get(block.tool_use_id) ?? 'unknown_tool',
          content: block.is_error ? `Error: ${result}` : result,
        });
      } else if (block.type === 'text') {
        userText += block.text;
      }
    }
    if (userText) {
      out.push({ role: 'user', content: userText });
    }
  }

  return out;
}

function toolResultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part: { type?: string; text?: string }) => (part?.type === 'text' ? (part.text ?? '') : ''))
      .join('');
  }
  return '';
}

function parseArguments(args: Record<string, unknown> | string): unknown {
  if (typeof args !== 'string') return args ?? {};
  try {
    return JSON.parse(args);
  } catch {
    // Left as a string: parseInput() rejects it and the model gets an error tool_result.
    return args;
  }
}

async function* readNdjson(body: ReadableStream<Uint8Array>): AsyncGenerator<OllamaChatChunk> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) yield JSON.parse(line) as OllamaChatChunk;
        newline = buffer.indexOf('\n');
      }
    }
    const rest = (buffer + decoder.decode()).trim();
    if (rest) yield JSON.parse(rest) as OllamaChatChunk;
  } finally {
    reader.releaseLock();
  }
}
