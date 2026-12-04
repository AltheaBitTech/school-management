import { ExamProctorEventType } from '@prisma/client';

export const EXAM_ERROR_CODES = {
  EXAM_NOT_FOUND: 'EXAM_NOT_FOUND',
  QUESTION_NOT_FOUND: 'EXAM_QUESTION_NOT_FOUND',
  ATTEMPT_NOT_FOUND: 'EXAM_ATTEMPT_NOT_FOUND',
  INVALID_SCHEDULE: 'EXAM_INVALID_SCHEDULE',
  INVALID_QUESTION: 'EXAM_INVALID_QUESTION',
  INVALID_TARGET: 'EXAM_INVALID_TARGET',
  NOT_EDITABLE: 'EXAM_NOT_EDITABLE',
  INVALID_TRANSITION: 'EXAM_INVALID_TRANSITION',
  NOT_READY_TO_PUBLISH: 'EXAM_NOT_READY_TO_PUBLISH',
  HAS_ATTEMPTS: 'EXAM_HAS_ATTEMPTS',
  NOT_ENDED: 'EXAM_NOT_ENDED',
  NOT_ELIGIBLE: 'EXAM_NOT_ELIGIBLE',
  NOT_OPEN: 'EXAM_NOT_OPEN',
  ATTEMPT_CLOSED: 'EXAM_ATTEMPT_CLOSED',
  ATTEMPT_IN_PROGRESS: 'EXAM_ATTEMPT_IN_PROGRESS',
  SESSION_REPLACED: 'EXAM_SESSION_REPLACED',
  INVALID_ANSWER: 'EXAM_INVALID_ANSWER',
  RESULTS_NOT_RELEASED: 'EXAM_RESULTS_NOT_RELEASED',
} as const;

/** Answers and submissions arriving this long after the deadline are still accepted (network latency). */
export const EXAM_DEADLINE_GRACE_MS = 15_000;

/** A student counts as online if a heartbeat arrived within this window. */
export const EXAM_ONLINE_WINDOW_MS = 45_000;

export const EXAM_MAX_QUESTIONS = 300;

/**
 * Interactive-transaction options for closing and grading attempts. Prisma's 5 s default is too
 * tight when the API and database are in different regions (serverless + hosted Postgres).
 */
export const EXAM_FINALIZE_TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;
export const EXAM_MAX_OPTIONS = 8;
export const EXAM_MAX_DURATION_MINUTES = 600;
export const EXAM_MAX_EVENTS_PER_BATCH = 25;
/** Upper bound on students considered for the live roster of one exam. */
export const EXAM_MAX_ROSTER = 5_000;

/** Events that count toward the violation limit. The rest are recorded for context only. */
export const EXAM_VIOLATION_EVENT_TYPES: ReadonlySet<ExamProctorEventType> = new Set([
  ExamProctorEventType.TAB_HIDDEN,
  ExamProctorEventType.WINDOW_BLUR,
  ExamProctorEventType.FULLSCREEN_EXIT,
  ExamProctorEventType.COPY_ATTEMPT,
  ExamProctorEventType.PASTE_ATTEMPT,
  ExamProctorEventType.NO_FACE,
  ExamProctorEventType.MULTIPLE_FACES,
  ExamProctorEventType.CAMERA_UNAVAILABLE,
  ExamProctorEventType.SESSION_REPLACED,
]);

/** Event types a browser may report. SESSION_REPLACED is recorded only by the server. */
export const CLIENT_REPORTABLE_EVENT_TYPES = Object.values(ExamProctorEventType).filter(
  (type) => type !== ExamProctorEventType.SESSION_REPLACED,
);

/** Cancelling a running exam closes and grades every open attempt in one transaction. */
export const EXAM_CANCEL_TX_OPTIONS = { maxWait: 10_000, timeout: 60_000 } as const;
