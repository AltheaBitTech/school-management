const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DROPPED_KEY_PATTERN = /^(id|.*Id|.*Ids|storageKey|checksum|.*[Pp]assword.*|.*[Tt]oken.*|.*[Hh]ash)$/;
const MAX_STRING_LENGTH = 2000;
const MAX_ARRAY_LENGTH = 25;
const MAX_DEPTH = 6;

/**
 * Prepares a service result for the model: removes internal identifiers and secrets,
 * trims long strings and arrays. IDs are never needed for answers and must not be
 * shown to users.
 */
export function sanitizeForModel(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') {
    if (UUID_PATTERN.test(value)) return undefined;
    return value.length > MAX_STRING_LENGTH ? `${value.slice(0, MAX_STRING_LENGTH)}…` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString();
  if (depth >= MAX_DEPTH) return undefined;
  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_ARRAY_LENGTH).map((item) => sanitizeForModel(item, depth + 1));
    return value.length > MAX_ARRAY_LENGTH ? [...items, `…${value.length - MAX_ARRAY_LENGTH} more`] : items;
  }
  if (typeof value === 'object') {
    // Prisma Decimal and similar value objects.
    if ('toFixed' in value && typeof (value as { toString: unknown }).toString === 'function') {
      return (value as { toString(): string }).toString();
    }
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (DROPPED_KEY_PATTERN.test(key)) continue;
      const sanitized = sanitizeForModel(child, depth + 1);
      if (sanitized !== undefined) out[key] = sanitized;
    }
    return out;
  }
  return undefined;
}

export function toModelJson(value: unknown): string {
  return JSON.stringify(sanitizeForModel(value));
}
