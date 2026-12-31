import { Decimal } from '@prisma/client/runtime/library';
import { LeaveBalance, Prisma } from '@prisma/client';
import {
  formatAttendanceDate,
  parseAttendanceDate,
} from '../../attendance/utils/attendance-date.util';

export { formatAttendanceDate as formatLeaveDate, parseAttendanceDate as parseLeaveDate };

export function calculateInclusiveCalendarDays(startDate: Date, endDate: Date): number {
  const millisecondsPerDay = 24 * 60 * 60 * 1000;
  const dayCount =
    Math.floor((endDate.getTime() - startDate.getTime()) / millisecondsPerDay) + 1;
  return dayCount;
}

export function calculateLeaveDuration(input: {
  startDate: Date;
  endDate: Date;
  isHalfDay: boolean;
}): number {
  if (input.isHalfDay) {
    return 0.5;
  }

  return calculateInclusiveCalendarDays(input.startDate, input.endDate);
}

export function decimalToNumber(value: Decimal | number): number {
  return typeof value === 'number' ? value : value.toNumber();
}

/** Leave balances move in half-day steps because requests can consume 0.5 day. */
export function isHalfDayIncrement(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value * 2 - Math.round(value * 2)) < 1e-9;
}

export function calculateAvailableBalance(balance: LeaveBalance): number {
  return (
    decimalToNumber(balance.openingBalance) +
    decimalToNumber(balance.allocatedAmount) +
    decimalToNumber(balance.adjustmentAmount) -
    decimalToNumber(balance.usedAmount) -
    decimalToNumber(balance.pendingAmount)
  );
}

export function normalizeLeaveTypeCode(code: string): string {
  return code.trim().toLowerCase();
}

export function isValidLeaveTypeCode(code: string): boolean {
  return /^[a-z0-9-]{2,32}$/.test(code);
}

export function datesOverlap(
  existingStart: Date,
  existingEnd: Date,
  requestedStart: Date,
  requestedEnd: Date,
): boolean {
  return existingStart <= requestedEnd && existingEnd >= requestedStart;
}

/**
 * Finds the balance row whose period covers `date` for the given staff + leave type.
 * Shared by submission (pre-check) and approval (authoritative, locked re-check).
 */
export function findCoveringLeaveBalance(
  client: Pick<Prisma.TransactionClient, 'leaveBalance'>,
  input: { organizationId: string; staffId: string; leaveTypeId: string; date: Date },
): Promise<LeaveBalance | null> {
  return client.leaveBalance.findFirst({
    where: {
      organizationId: input.organizationId,
      staffId: input.staffId,
      leaveTypeId: input.leaveTypeId,
      periodStart: { lte: input.date },
      periodEnd: { gte: input.date },
    },
  });
}
