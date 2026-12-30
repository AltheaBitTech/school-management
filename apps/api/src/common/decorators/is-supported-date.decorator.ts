import { isISO8601, ValidateBy } from 'class-validator';

export const MIN_SUPPORTED_YEAR = 1900;
export const MAX_SUPPORTED_YEAR = 2099;
export const UNSUPPORTED_DATE_MESSAGE = `Enter a valid date between ${MIN_SUPPORTED_YEAR} and ${MAX_SUPPORTED_YEAR}.`;

export function hasSupportedYear(value: unknown): boolean {
  const match = typeof value === 'string' ? /^(\d{4})-/.exec(value) : null;
  const year = match ? Number(match[1]) : NaN;
  return year >= MIN_SUPPORTED_YEAR && year <= MAX_SUPPORTED_YEAR;
}

/** ISO date or date-time with a realistic four-digit year. */
export function IsSupportedDate(): PropertyDecorator {
  return ValidateBy({
    name: 'isSupportedDate',
    validator: {
      validate: (value: unknown) => hasSupportedYear(value) && isISO8601(value as string, { strict: true }),
      defaultMessage: () => UNSUPPORTED_DATE_MESSAGE,
    },
  });
}
