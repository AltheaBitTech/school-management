export function rangesOverlap(
  startA: string,
  endA: string | null,
  startB: string,
  endB: string | null,
): boolean {
  const aEnd = endA ?? '9999-12-31';
  const bEnd = endB ?? '9999-12-31';
  return startA <= bEnd && startB <= aEnd;
}

export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function coversDate(start: string, end: string | null, day: string): boolean {
  return start <= day && (end === null || end >= day);
}
