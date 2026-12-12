import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { ASSISTANT_CONFIG_KEY } from '../../config/assistant.configuration';
import { LlmRoundEvent, LlmRoundRequest, LlmRoundResult, LlmUnavailableError } from './llm-provider';
import { OllamaLlmProvider, toOllamaMessages } from './ollama-llm.provider';

const configService = {
  get: (key: string) =>
    key === ASSISTANT_CONFIG_KEY
      ? { ollamaBaseUrl: 'http://ollama.test', ollamaChatModel: 'qwen3:8b' }
      : undefined,
} as unknown as ConfigService;

const request: LlmRoundRequest = {
  system: 'SYSTEM',
  userContext: 'CONTEXT',
  tools: [
    {
      name: 'get_my_leave_balances',
      description: 'Leave balances',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
  ],
  messages: [{ role: 'user', content: [{ type: 'text', text: 'my leave?' }] }],
  forceAnswer: false,
};

/** A fetch Response whose body streams the given NDJSON lines in two uneven pieces. */
function ndjsonResponse(chunks: object[]): Response {
  const text = chunks.map((chunk) => JSON.stringify(chunk)).join('\n') + '\n';
  const encoder = new TextEncoder();
  const cut = Math.floor(text.length / 3);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(text.slice(0, cut)));
      controller.enqueue(encoder.encode(text.slice(cut)));
      controller.close();
    },
  });
  return new Response(body, { status: 200 });
}

async function run(provider: OllamaLlmProvider, req = request): Promise<{ events: LlmRoundEvent[]; result: LlmRoundResult }> {
  const events: LlmRoundEvent[] = [];
  for await (const event of provider.streamRound(req)) events.push(event);
  const end = events.at(-1);
  if (end?.type !== 'round_end') throw new Error('no round_end');
  return { events, result: end.result };
}

describe('OllamaLlmProvider', () => {
  const fetchMock = jest.fn();
  const provider = new OllamaLlmProvider(configService);

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it('streams text and reports usage', async () => {
    fetchMock.mockResolvedValue(
      ndjsonResponse([
        { message: { content: 'You have ' }, done: false },
        { message: { content: '4 days.' }, done: false },
        { message: { content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 120, eval_count: 8 },
      ]),
    );

    const { events, result } = await run(provider);

    expect(events.filter((e) => e.type === 'text_delta')).toEqual([
      { type: 'text_delta', text: 'You have ' },
      { type: 'text_delta', text: '4 days.' },
    ]);
    expect(result).toMatchObject({
      text: 'You have 4 days.',
      stopReason: 'end_turn',
      usage: { input: 120, output: 8, cacheRead: 0 },
      content: [{ type: 'text', text: 'You have 4 days.' }],
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://ollama.test/api/chat');
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ model: 'qwen3:8b', stream: true });
    expect(body.messages.slice(0, 2)).toEqual([
      { role: 'system', content: 'SYSTEM' },
      { role: 'system', content: 'CONTEXT' },
    ]);
    expect(body.tools[0]).toMatchObject({ type: 'function', function: { name: 'get_my_leave_balances' } });
  });

  it('turns tool calls into tool_use blocks with generated ids', async () => {
    fetchMock.mockResolvedValue(
      ndjsonResponse([
        { message: { content: '', tool_calls: [{ function: { name: 'get_my_leave_balances', arguments: {} } }] }, done: false },
        { message: { content: '' }, done: true, done_reason: 'stop' },
      ]),
    );

    const { events, result } = await run(provider);

    expect(events).toContainEqual({ type: 'tool_use_start', name: 'get_my_leave_balances' });
    expect(result.stopReason).toBe('tool_use');
    expect(result.toolUses).toEqual([{ id: expect.stringMatching(/^ollama_/), name: 'get_my_leave_balances', input: {} }]);
    expect(result.content).toEqual([
      { type: 'tool_use', id: result.toolUses[0].id, name: 'get_my_leave_balances', input: {} },
    ]);
  });

  it('parses string arguments', async () => {
    fetchMock.mockResolvedValue(
      ndjsonResponse([
        { message: { tool_calls: [{ function: { name: 'list_notices', arguments: '{"limit":3}' } }] }, done: true },
      ]),
    );

    const { result } = await run(provider);

    expect(result.toolUses[0].input).toEqual({ limit: 3 });
  });

  it('offers no tools on the forced final round', async () => {
    fetchMock.mockResolvedValue(ndjsonResponse([{ message: { content: 'ok' }, done: true }]));

    await run(provider, { ...request, forceAnswer: true });

    expect(JSON.parse(fetchMock.mock.calls[0][1].body).tools).toBeUndefined();
  });

  it('maps a length stop to max_tokens', async () => {
    fetchMock.mockResolvedValue(ndjsonResponse([{ message: { content: 'cut' }, done: true, done_reason: 'length' }]));

    const { result } = await run(provider);

    expect(result.stopReason).toBe('max_tokens');
  });

  it('reports an unreachable server as LlmUnavailableError', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    await expect(run(provider)).rejects.toBeInstanceOf(LlmUnavailableError);
  });

  it('reports a missing model as LlmUnavailableError', async () => {
    fetchMock.mockResolvedValue(new Response('{"error":"model \\"qwen3:8b\\" not found"}', { status: 404 }));

    await expect(run(provider)).rejects.toThrow(/404.*not found/);
  });

  it('reports an error line inside the stream', async () => {
    fetchMock.mockResolvedValue(ndjsonResponse([{ error: 'out of memory' }]));

    await expect(run(provider)).rejects.toThrow(/out of memory/);
  });
});

describe('toOllamaMessages', () => {
  it('converts Claude-shaped history, dropping thinking and pairing tool results by name', () => {
    const messages = toOllamaMessages([
      { role: 'user', content: [{ type: 'text', text: 'my leave?' }] },
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'secret reasoning', signature: 'sig' },
          { type: 'text', text: 'Checking.' },
          { type: 'tool_use', id: 'tu1', name: 'get_my_leave_balances', input: {} },
        ],
      },
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'tu1', content: '{"remaining":4}' }],
      },
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'tu-missing', content: 'boom', is_error: true }],
      },
      { role: 'assistant', content: 'plain string reply' },
    ]);

    expect(messages).toEqual([
      { role: 'user', content: 'my leave?' },
      {
        role: 'assistant',
        content: 'Checking.',
        tool_calls: [{ function: { name: 'get_my_leave_balances', arguments: {} } }],
      },
      { role: 'tool', tool_name: 'get_my_leave_balances', content: '{"remaining":4}' },
      { role: 'tool', tool_name: 'unknown_tool', content: 'Error: boom' },
      { role: 'assistant', content: 'plain string reply' },
    ]);
    expect(JSON.stringify(messages)).not.toContain('secret reasoning');
  });
});
