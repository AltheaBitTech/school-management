import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiStream } from './client';
import { setAccessToken } from '@/lib/auth/session';

function sseResponse(body: string): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      // Split mid-event to exercise incremental parsing.
      controller.enqueue(encoder.encode(body.slice(0, 7)));
      controller.enqueue(encoder.encode(body.slice(7)));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('apiStream', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_API_URL = 'http://api.test';
    setAccessToken('token-1');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('streams events with the bearer token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(sseResponse('event: text_delta\ndata: {"text":"Hello"}\n\nevent: done\ndata: {}\n\n'));
    vi.stubGlobal('fetch', fetchMock);
    const events: unknown[] = [];

    await apiStream('/assistant/conversations/c1/messages', { message: 'hi' }, (message) => events.push(message));

    expect(events).toEqual([
      { event: 'text_delta', data: { text: 'Hello' } },
      { event: 'done', data: {} },
    ]);
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers.Authorization).toBe('Bearer token-1');
    expect(init.body).toBe('{"message":"hi"}');
  });

  it('refreshes the access token once on 401 and retries', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(401, { message: 'Unauthorized' }))
      .mockResolvedValueOnce(jsonResponse(200, { data: { accessToken: 'token-2' } }))
      .mockResolvedValueOnce(sseResponse('event: done\ndata: {}\n\n'));
    vi.stubGlobal('fetch', fetchMock);
    const events: unknown[] = [];

    await apiStream('/x', {}, (message) => events.push(message));

    expect(fetchMock.mock.calls[1][0]).toBe('http://api.test/api/v1/auth/refresh');
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe('Bearer token-2');
    expect(events).toEqual([{ event: 'done', data: {} }]);
  });

  it('throws an ApiError with the server code before streaming', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse(409, { message: 'You switched role.', code: 'ASSISTANT_ROLE_CHANGED' })),
    );

    const promise = apiStream('/x', {}, () => undefined);
    await expect(promise).rejects.toBeInstanceOf(ApiError);
    await expect(promise).rejects.toMatchObject({ statusCode: 409, code: 'ASSISTANT_ROLE_CHANGED' });
  });
});
