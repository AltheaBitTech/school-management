import { apiClient } from '@/lib/api/client';
import type { PaginationMeta } from '@/lib/departments/departments-client';

export type ExamStatus = 'DRAFT' | 'PUBLISHED' | 'CANCELLED' | 'ARCHIVED';
export type ExamPhase = 'DRAFT' | 'UPCOMING' | 'LIVE' | 'ENDED' | 'CANCELLED' | 'ARCHIVED';
export type ExamQuestionType = 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE' | 'TRUE_FALSE';
export type ExamTargetType = 'CLASS' | 'SECTION' | 'STUDENT';
export type ExamAttemptStatus = 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED' | 'TERMINATED';
export type ExamReviewOutcome = 'CLEARED' | 'MISCONDUCT';
export type ProctorEventType =
  | 'TAB_HIDDEN'
  | 'WINDOW_BLUR'
  | 'FULLSCREEN_EXIT'
  | 'COPY_ATTEMPT'
  | 'PASTE_ATTEMPT'
  | 'CONTEXT_MENU'
  | 'KEYBOARD_SHORTCUT'
  | 'NO_FACE'
  | 'MULTIPLE_FACES'
  | 'CAMERA_UNAVAILABLE'
  | 'SESSION_REPLACED';
export type RosterState = 'NOT_STARTED' | ExamAttemptStatus;
export type RosterFilter = 'NOT_STARTED' | 'IN_PROGRESS' | 'FINISHED' | 'TERMINATED' | 'FLAGGED';
export type RosterSort = 'violations' | 'name' | 'score';

export interface ExamSummary {
  id: string;
  title: string;
  subject: string | null;
  instructions: string | null;
  status: ExamStatus;
  phase: ExamPhase;
  startAt: string;
  endAt: string;
  durationMinutes: number;
  totalMarks: number;
  passMarks: number | null;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  requireFullscreen: boolean;
  requireWebcam: boolean;
  violationLimit: number | null;
  questionCount: number;
  attemptCount: number;
  createdByUserId: string;
  publishedAt: string | null;
  resultsPublishedAt: string | null;
  cancelledAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExamQuestionOption {
  id?: string;
  text: string;
  isCorrect: boolean;
}

export interface ExamQuestion {
  id: string;
  position: number;
  type: ExamQuestionType;
  text: string;
  marks: number;
  negativeMarks: number;
  explanation: string | null;
  options: Required<ExamQuestionOption>[];
}

export interface ExamTarget {
  id: string;
  targetType: ExamTargetType;
  classId: string | null;
  sectionId: string | null;
  studentId: string | null;
  label: string;
}

export interface ExamDetail extends ExamSummary {
  eligibleStudentCount: number;
  questions: ExamQuestion[];
  targets: ExamTarget[];
}

export interface ExamSettingsInput {
  title: string;
  subject?: string | null;
  instructions?: string | null;
  startAt: string;
  endAt: string;
  durationMinutes: number;
  passMarks?: number | null;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  requireFullscreen: boolean;
  requireWebcam: boolean;
  violationLimit?: number | null;
}

export interface ExamQuestionInput {
  type: ExamQuestionType;
  text: string;
  marks: number;
  negativeMarks?: number;
  explanation?: string | null;
  options: { text: string; isCorrect: boolean }[];
}

export interface RosterRow {
  studentId: string;
  studentName: string;
  studentCode: string;
  groupLabel: string | null;
  state: RosterState;
  online: boolean;
  attemptId: string | null;
  startedAt: string | null;
  deadlineAt: string | null;
  submittedAt: string | null;
  lastSeenAt: string | null;
  answeredCount: number;
  violationCount: number;
  score: number | null;
  reviewOutcome: ExamReviewOutcome | null;
}

export interface ExamRoster {
  data: RosterRow[];
  meta: PaginationMeta;
  summary: {
    assigned: number;
    notStarted: number;
    inProgress: number;
    online: number;
    finished: number;
    terminated: number;
    flagged: number;
    rosterTruncated: boolean;
  };
  exam: {
    id: string;
    title: string;
    phase: ExamPhase;
    totalMarks: number;
    passMarks: number | null;
    violationLimit: number | null;
    resultsPublishedAt: string | null;
  };
  recentViolations: { id: string; type: ProctorEventType; occurredAt: string; attemptId: string; studentName: string }[];
  serverNow: string;
}

export interface ExamAttemptDetail {
  id: string;
  examId: string;
  examTitle: string;
  totalMarks: number;
  violationLimit: number | null;
  student: { id: string; name: string; studentCode: string; groupLabel: string | null };
  status: ExamAttemptStatus;
  online: boolean;
  startedAt: string;
  deadlineAt: string;
  submittedAt: string | null;
  lastSeenAt: string | null;
  questionCount: number;
  answeredCount: number;
  correctCount: number | null;
  score: number | null;
  violationCount: number;
  ipAddress: string | null;
  userAgent: string | null;
  terminatedReason: string | null;
  terminatedBy: string | null;
  reviewOutcome: ExamReviewOutcome | null;
  reviewNote: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  eventCounts: Partial<Record<ProctorEventType, number>>;
  events: {
    id: string;
    type: ProctorEventType;
    isViolation: boolean;
    occurredAt: string;
    receivedAt: string;
    details: Record<string, string | number | boolean> | null;
  }[];
}

interface DataResponse<T> {
  data: T;
}

export const EXAM_STATUSES: ExamStatus[] = ['DRAFT', 'PUBLISHED', 'CANCELLED', 'ARCHIVED'];
export const EXAM_QUESTION_TYPES: ExamQuestionType[] = ['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE'];

export async function listExams(params?: {
  page?: number;
  pageSize?: number;
  status?: ExamStatus;
  search?: string;
}): Promise<{ data: ExamSummary[]; meta: PaginationMeta }> {
  const query = new URLSearchParams();
  if (params?.page) query.set('page', String(params.page));
  if (params?.pageSize) query.set('pageSize', String(params.pageSize));
  if (params?.status) query.set('status', params.status);
  if (params?.search) query.set('search', params.search);
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return apiClient.get(`/exams${suffix}`, { auth: true });
}

export async function getExam(id: string): Promise<ExamDetail> {
  return (await apiClient.get<DataResponse<ExamDetail>>(`/exams/${id}`, { auth: true })).data;
}

export async function createExam(input: ExamSettingsInput): Promise<ExamDetail> {
  return (await apiClient.post<DataResponse<ExamDetail>>('/exams', input)).data;
}

export async function updateExam(id: string, input: Partial<ExamSettingsInput>): Promise<ExamDetail> {
  return (await apiClient.patch<DataResponse<ExamDetail>>(`/exams/${id}`, input)).data;
}

export async function deleteExam(id: string): Promise<void> {
  await apiClient.delete(`/exams/${id}`);
}

export async function addExamQuestion(examId: string, input: ExamQuestionInput): Promise<ExamDetail> {
  return (await apiClient.post<DataResponse<ExamDetail>>(`/exams/${examId}/questions`, input)).data;
}

export async function updateExamQuestion(examId: string, questionId: string, input: ExamQuestionInput): Promise<ExamDetail> {
  return (await apiClient.put<DataResponse<ExamDetail>>(`/exams/${examId}/questions/${questionId}`, input)).data;
}

export async function deleteExamQuestion(examId: string, questionId: string): Promise<ExamDetail> {
  return (await apiClient.delete<DataResponse<ExamDetail>>(`/exams/${examId}/questions/${questionId}`)).data;
}

export async function reorderExamQuestions(examId: string, questionIds: string[]): Promise<ExamDetail> {
  return (await apiClient.put<DataResponse<ExamDetail>>(`/exams/${examId}/questions/order`, { questionIds })).data;
}

export async function setExamTargets(
  examId: string,
  input: { classIds: string[]; sectionIds: string[]; studentIds: string[] },
): Promise<ExamDetail> {
  return (await apiClient.put<DataResponse<ExamDetail>>(`/exams/${examId}/targets`, input)).data;
}

export type ExamLifecycleAction = 'publish' | 'unpublish' | 'cancel' | 'archive' | 'release-results';

export async function runExamAction(examId: string, action: ExamLifecycleAction): Promise<ExamDetail> {
  return (await apiClient.post<DataResponse<ExamDetail>>(`/exams/${examId}/${action}`)).data;
}

export async function getExamRoster(
  examId: string,
  params: { filter?: RosterFilter; sort?: RosterSort; page?: number; pageSize?: number } = {},
): Promise<ExamRoster> {
  const query = new URLSearchParams();
  if (params.filter) query.set('filter', params.filter);
  if (params.sort) query.set('sort', params.sort);
  if (params.page) query.set('page', String(params.page));
  if (params.pageSize) query.set('pageSize', String(params.pageSize));
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return apiClient.get(`/exams/${examId}/roster${suffix}`, { auth: true });
}

export async function getExamAttempt(examId: string, attemptId: string): Promise<ExamAttemptDetail> {
  return (await apiClient.get<DataResponse<ExamAttemptDetail>>(`/exams/${examId}/attempts/${attemptId}`, { auth: true })).data;
}

export async function terminateExamAttempt(examId: string, attemptId: string, reason: string): Promise<ExamAttemptDetail> {
  return (await apiClient.post<DataResponse<ExamAttemptDetail>>(`/exams/${examId}/attempts/${attemptId}/terminate`, { reason })).data;
}

export async function reviewExamAttempt(
  examId: string,
  attemptId: string,
  input: { outcome: ExamReviewOutcome; note?: string },
): Promise<ExamAttemptDetail> {
  return (await apiClient.post<DataResponse<ExamAttemptDetail>>(`/exams/${examId}/attempts/${attemptId}/review`, input)).data;
}

const PHASE_LABELS: Record<ExamPhase, string> = {
  DRAFT: 'Draft',
  UPCOMING: 'Upcoming',
  LIVE: 'Live',
  ENDED: 'Ended',
  CANCELLED: 'Cancelled',
  ARCHIVED: 'Archived',
};

const QUESTION_TYPE_LABELS: Record<ExamQuestionType, string> = {
  SINGLE_CHOICE: 'Single choice',
  MULTIPLE_CHOICE: 'Multiple choice',
  TRUE_FALSE: 'True / false',
};

const ROSTER_STATE_LABELS: Record<RosterState, string> = {
  NOT_STARTED: 'Not started',
  IN_PROGRESS: 'In progress',
  SUBMITTED: 'Submitted',
  AUTO_SUBMITTED: 'Auto-submitted',
  TERMINATED: 'Ended early',
};

const PROCTOR_EVENT_LABELS: Record<ProctorEventType, string> = {
  TAB_HIDDEN: 'Left the exam tab',
  WINDOW_BLUR: 'Switched to another window',
  FULLSCREEN_EXIT: 'Exited full screen',
  COPY_ATTEMPT: 'Tried to copy',
  PASTE_ATTEMPT: 'Tried to paste',
  CONTEXT_MENU: 'Right-clicked',
  KEYBOARD_SHORTCUT: 'Used a blocked shortcut',
  NO_FACE: 'No face on camera',
  MULTIPLE_FACES: 'More than one face on camera',
  CAMERA_UNAVAILABLE: 'Camera off or blocked',
  SESSION_REPLACED: 'Opened on another tab or device',
};

export const formatExamPhase = (phase: ExamPhase): string => PHASE_LABELS[phase];
export const formatQuestionType = (type: ExamQuestionType): string => QUESTION_TYPE_LABELS[type];
export const formatRosterState = (state: RosterState): string => ROSTER_STATE_LABELS[state];
export const formatProctorEvent = (type: ProctorEventType): string => PROCTOR_EVENT_LABELS[type] ?? type;

export function formatMarks(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0$/, '');
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}
