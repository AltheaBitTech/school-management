import { chunkText, normalizeWhitespace } from './chunker.util';

describe('chunkText', () => {
  it('returns no chunks for blank text', () => {
    expect(chunkText('   \n\n  ')).toEqual([]);
  });

  it('keeps short text in a single chunk', () => {
    expect(chunkText('Leave policy\n\nStaff get 12 casual leaves.')).toEqual([
      'Leave policy\n\nStaff get 12 casual leaves.',
    ]);
  });

  it('splits long text into chunks no longer than the limit, with overlap', () => {
    const paragraph = (n: number) => `Paragraph ${n}. ${'word '.repeat(60).trim()}.`;
    const text = Array.from({ length: 20 }, (_, i) => paragraph(i)).join('\n\n');

    const chunks = chunkText(text, { maxTokens: 100, overlapTokens: 20 });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(400);
    }
    // Every paragraph heading survives somewhere.
    for (let i = 0; i < 20; i++) {
      expect(chunks.some((chunk) => chunk.includes(`Paragraph ${i}.`))).toBe(true);
    }
    // Overlap: the start of chunk 2 repeats text from the end of chunk 1.
    const tailWords = chunks[0].split(' ').slice(-3).join(' ');
    expect(chunks[1]).toContain(tailWords);
  });

  it('hard-splits a single paragraph with no sentence breaks', () => {
    const chunks = chunkText('x'.repeat(1000), { maxTokens: 50, overlapTokens: 0 });
    expect(chunks.every((chunk) => chunk.length <= 200)).toBe(true);
    expect(chunks.join('')).toBe('x'.repeat(1000));
  });
});

describe('normalizeWhitespace', () => {
  it('collapses spaces and extra blank lines', () => {
    expect(normalizeWhitespace('a   b\r\n\r\n\r\n\r\nc ')).toBe('a b\n\nc');
  });
});
