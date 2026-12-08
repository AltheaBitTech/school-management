/** Roughly 4 characters per token for English text. */
const CHARS_PER_TOKEN = 4;
export const DEFAULT_CHUNK_TOKENS = 800;
export const DEFAULT_OVERLAP_TOKENS = 100;

export interface ChunkOptions {
  maxTokens?: number;
  overlapTokens?: number;
}

export function normalizeWhitespace(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Splits text into chunks of about `maxTokens`, breaking on blank lines (paragraphs and
 * headings) first and on sentence or word boundaries only when a paragraph is too long.
 * Consecutive chunks share about `overlapTokens` of trailing context.
 */
export function chunkText(text: string, options: ChunkOptions = {}): string[] {
  const maxChars = (options.maxTokens ?? DEFAULT_CHUNK_TOKENS) * CHARS_PER_TOKEN;
  const overlapChars = (options.overlapTokens ?? DEFAULT_OVERLAP_TOKENS) * CHARS_PER_TOKEN;
  const normalized = normalizeWhitespace(text);
  if (!normalized) {
    return [];
  }

  const pieces = normalized
    .split(/\n\n/)
    .flatMap((paragraph) => splitLongPiece(paragraph, maxChars));

  const chunks: string[] = [];
  let current = '';
  for (const piece of pieces) {
    const candidate = current ? `${current}\n\n${piece}` : piece;
    if (candidate.length <= maxChars) {
      current = candidate;
      continue;
    }
    if (current) {
      chunks.push(current);
      const overlap = tailOverlap(current, overlapChars);
      current = overlap && overlap.length + piece.length + 2 <= maxChars ? `${overlap}\n\n${piece}` : piece;
    } else {
      current = piece;
    }
  }
  if (current) {
    chunks.push(current);
  }
  return chunks;
}

function splitLongPiece(piece: string, maxChars: number): string[] {
  if (piece.length <= maxChars) {
    return [piece];
  }
  const sentences = piece.match(/[^.!?\n]+(?:[.!?]+|\n|$)\s*/g) ?? [piece];
  const out: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      if (current) {
        out.push(current.trim());
        current = '';
      }
      for (let i = 0; i < sentence.length; i += maxChars) {
        out.push(sentence.slice(i, i + maxChars).trim());
      }
      continue;
    }
    if ((current + sentence).length > maxChars) {
      out.push(current.trim());
      current = sentence;
    } else {
      current += sentence;
    }
  }
  if (current.trim()) {
    out.push(current.trim());
  }
  return out.filter(Boolean);
}

function tailOverlap(text: string, overlapChars: number): string {
  if (overlapChars <= 0 || text.length <= overlapChars) {
    return '';
  }
  const tail = text.slice(-overlapChars);
  const firstSpace = tail.indexOf(' ');
  return (firstSpace >= 0 ? tail.slice(firstSpace + 1) : tail).trim();
}
