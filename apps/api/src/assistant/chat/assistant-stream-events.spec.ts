import { formatSseEvent } from './assistant-stream-events';

describe('formatSseEvent', () => {
  it('writes the event name and a JSON data line terminated by a blank line', () => {
    expect(formatSseEvent({ type: 'text_delta', text: 'Hi\nthere' })).toBe(
      'event: text_delta\ndata: {"text":"Hi\\nthere"}\n\n',
    );
  });
});
