import { describe, expect, it } from 'vitest';
import { createSseParser, type SseMessage } from './sse';

function parse(chunks: string[]): SseMessage[] {
  const out: SseMessage[] = [];
  const parser = createSseParser((message) => out.push(message));
  chunks.forEach((chunk) => parser.push(chunk));
  parser.flush();
  return out;
}

describe('createSseParser', () => {
  it('parses named events with JSON data', () => {
    expect(parse(['event: text_delta\ndata: {"text":"Hi"}\n\n'])).toEqual([
      { event: 'text_delta', data: { text: 'Hi' } },
    ]);
  });

  it('handles events split across arbitrary chunk boundaries and CRLF', () => {
    const messages = parse(['event: tool', '_status\r\ndata: {"lab', 'el":"Checking"}\r\n', '\r\nevent: done\ndata: {}\n\n']);
    expect(messages).toEqual([
      { event: 'tool_status', data: { label: 'Checking' } },
      { event: 'done', data: {} },
    ]);
  });

  it('ignores comments and passes non-JSON data through as text', () => {
    expect(parse([': keep-alive\n\ndata: plain\n\n'])).toEqual([{ event: 'message', data: 'plain' }]);
  });

  it('dispatches a final event without a trailing blank line on flush', () => {
    expect(parse(['event: done\ndata: {"messageId":"m1"}'])).toEqual([{ event: 'done', data: { messageId: 'm1' } }]);
  });
});
