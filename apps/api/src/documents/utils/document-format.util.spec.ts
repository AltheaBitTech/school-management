import { formatDocumentDateTime } from './document-format.util';

describe('formatDocumentDateTime', () => {
  const instant = new Date('2026-12-29T11:17:00.000Z');

  it('shows the time in the institution timezone with its label', () => {
    const text = formatDocumentDateTime(instant, 'Asia/Kolkata');
    expect(text).toContain('29 Dec 2026');
    expect(text).toMatch(/04:47\s*pm/i);
    expect(text).toContain('IST');
  });

  it('rolls the date over when local time passes midnight', () => {
    expect(formatDocumentDateTime(new Date('2026-12-29T20:00:00.000Z'), 'Asia/Kolkata')).toContain('30 Dec 2026');
  });

  it.each([undefined, null, 'Not/AZone'])('falls back to UTC for timezone %p', (timezone) => {
    const text = formatDocumentDateTime(instant, timezone);
    expect(text).toMatch(/11:17\s*am/i);
    expect(text).toContain('UTC');
  });
});
