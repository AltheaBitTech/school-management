import { ToolInputError } from './assistant-tool.types';

type RawInput = Record<string, unknown>;

export function asObject(raw: unknown, allowedKeys: string[]): RawInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ToolInputError('Input must be an object');
  }
  const unknownKeys = Object.keys(raw).filter((key) => !allowedKeys.includes(key));
  if (unknownKeys.length > 0) {
    throw new ToolInputError(`Unknown input fields: ${unknownKeys.join(', ')}`);
  }
  return raw as RawInput;
}

export function readString(
  input: RawInput,
  key: string,
  options: { required?: boolean; maxLength?: number } = {},
): string | undefined {
  const value = input[key];
  if (value === undefined || value === null || value === '') {
    if (options.required) throw new ToolInputError(`${key} is required`);
    return undefined;
  }
  if (typeof value !== 'string') throw new ToolInputError(`${key} must be a string`);
  const trimmed = value.trim();
  if (options.required && !trimmed) throw new ToolInputError(`${key} is required`);
  if (options.maxLength && trimmed.length > options.maxLength) {
    throw new ToolInputError(`${key} must be at most ${options.maxLength} characters`);
  }
  return trimmed || undefined;
}

export function readEnum<T extends string>(input: RawInput, key: string, values: readonly T[]): T | undefined {
  const value = readString(input, key);
  if (value === undefined) return undefined;
  if (!(values as readonly string[]).includes(value)) {
    throw new ToolInputError(`${key} must be one of: ${values.join(', ')}`);
  }
  return value as T;
}

export function readPage(input: RawInput): number {
  const value = input.page;
  if (value === undefined || value === null) return 1;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 50) {
    throw new ToolInputError('page must be an integer between 1 and 50');
  }
  return value;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function readDate(input: RawInput, key: string): string | undefined {
  const value = readString(input, key);
  if (value === undefined) return undefined;
  if (!DATE_PATTERN.test(value) || Number.isNaN(Date.parse(value))) {
    throw new ToolInputError(`${key} must be a date in YYYY-MM-DD format`);
  }
  return value;
}

export const PAGE_PROPERTY = {
  type: 'integer',
  minimum: 1,
  maximum: 50,
  description: 'Page number, starting at 1. Ask for the next page only if the user wants more.',
};
