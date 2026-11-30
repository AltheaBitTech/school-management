import { apiClient } from '@/lib/api/client';
import type { ExamAttemptStatus, ExamPhase, ExamQuestionType, ProctorEventType } from './exams-client';

export interface StudentExam {
  id: string;
  title: string;
  subject: string | null;
  instructions: string | null;
  phase: ExamPhase;
  startAt: string;
  endAt: string;
  durationMinutes: number;
  totalMarks: number;
  passMarks: number | null;
  questionCount: number;
  requireFullscreen: boolean;
  requireWebcam: boolean;
  violationLimit: number | null;
  canStart: boolean;
  resultAvailable: boolean;
  attempt: {
    id: string;
    status: ExamAttemptStatus;
    startedAt: string;
    deadlineAt: string;
    submittedAt: string | null;
    terminatedReason: string | null;
  } | null;
}

export interface AttemptState {
  id: string;
  examId: string;
  status: ExamAttemptStatus;
  startedAt: string;
  deadlineAt: string;
  submittedAt: string | null;
  answeredCount: number;
  violationCount: number;
  violationLimit: number | null;
  terminatedReason: string | null;
  serverNow: string;
}

export interface ExamPaper {
  sessionToken: string;
  attempt: AttemptState;
  exam: {
    id: string;
    title: string;
    subject: string | null;
    instructions: string | null;
    totalMarks: number;
    requireFullscreen: boolean;
    requireWebcam: boolean;
    violationLimit: number | null;
  };
  questions: {
    id: string;
    number: number;
    type: ExamQuestionType;
    text: string;
    marks: number;
    negativeMarks: number;
    options: { id: string; text: string }[];
  }[];
  answers: Record<string, string[]>;
}

export type StudentExamResult =
  | { examId: string; title: string; attempted: false }
  | { examId: string; title: string; attempted: true; withheld: true; reviewNote: string | null }
  | {
      examId: string;
      title: string;
      attempted: true;
      withheld: false;
      status: ExamAttemptStatus;
      score: number;
      totalMarks: number;
      passMarks: number | null;
      passed: boolean | null;
      correctCount: number;
      questionCount: number;
      submittedAt: string | null;
      questions: {
        id: string;
        position: number;
        type: ExamQuestionType;
        text: string;
        marks: number;
        explanation: string | null;
        selectedOptionIds: string[];
        isCorrect: boolean | null;
        marksAwarded: number;
        options: { id: string; text: string; isCorrect: boolean }[];
      }[];
    };

export interface ProctorEventInput {
  type: ProctorEventType;
  occurredAt: string;
  details?: Record<string, string | number | boolean>;
}

interface DataResponse<T> {
  data: T;
}

export async function listMyExams(): Promise<StudentExam[]> {
  return (await apiClient.get<DataResponse<StudentExam[]>>('/student-self/exams', { auth: true })).data;
}

export async function getMyExam(examId: string): Promise<StudentExam> {
  return (await apiClient.get<DataResponse<StudentExam>>(`/student-self/exams/${examId}`, { auth: true })).data;
}

export async function startExam(examId: string, resumeToken?: string): Promise<ExamPaper> {
  return (await apiClient.post<DataResponse<ExamPaper>>(`/student-self/exams/${examId}/start`, resumeToken ? { resumeToken } : {})).data;
}

export async function saveExamAnswer(
  attemptId: string,
  questionId: string,
  sessionToken: string,
  selectedOptionIds: string[],
): Promise<{ questionId: string; selectedOptionIds: string[]; answeredCount: number }> {
  return (
    await apiClient.put<DataResponse<{ questionId: string; selectedOptionIds: string[]; answeredCount: number }>>(
      `/student-self/exam-attempts/${attemptId}/answers/${questionId}`,
      { sessionToken, selectedOptionIds },
    )
  ).data;
}

export async function sendExamHeartbeat(attemptId: string, sessionToken: string): Promise<AttemptState> {
  return (await apiClient.post<DataResponse<AttemptState>>(`/student-self/exam-attempts/${attemptId}/heartbeat`, { sessionToken })).data;
}

export async function reportProctorEvents(attemptId: string, sessionToken: string, events: ProctorEventInput[]): Promise<AttemptState> {
  return (
    await apiClient.post<DataResponse<AttemptState>>(`/student-self/exam-attempts/${attemptId}/events`, { sessionToken, events })
  ).data;
}

export async function submitExam(attemptId: string, sessionToken: string): Promise<AttemptState> {
  return (await apiClient.post<DataResponse<AttemptState>>(`/student-self/exam-attempts/${attemptId}/submit`, { sessionToken })).data;
}

export async function getMyExamResult(examId: string): Promise<StudentExamResult> {
  return (await apiClient.get<DataResponse<StudentExamResult>>(`/student-self/exams/${examId}/result`, { auth: true })).data;
}

/** The session token lives only in this tab, so a reload resumes silently but a second tab does not. */
const tokenKey = (examId: string) => `campusops.exam-session.${examId}`;

export function readExamSessionToken(examId: string): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.sessionStorage.getItem(tokenKey(examId)) ?? undefined;
}

export function storeExamSessionToken(examId: string, token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) window.sessionStorage.setItem(tokenKey(examId), token);
  else window.sessionStorage.removeItem(tokenKey(examId));
}

/** One line telling the student where they stand with an exam. */
export function describeStudentExam(exam: StudentExam): { status: string; label: string } {
  const attempt = exam.attempt;
  if (attempt?.status === 'IN_PROGRESS' && exam.canStart) return { status: 'IN_PROGRESS', label: 'In progress — resume now' };
  if (attempt && attempt.status !== 'IN_PROGRESS') {
    if (exam.resultAvailable) return { status: 'PUBLISHED', label: 'Result available' };
    if (attempt.status === 'TERMINATED') return { status: 'TERMINATED', label: 'Ended early' };
    return { status: 'SUBMITTED', label: 'Submitted — waiting for results' };
  }
  if (exam.phase === 'UPCOMING') return { status: 'UPCOMING', label: 'Upcoming' };
  if (exam.phase === 'LIVE') return { status: 'LIVE', label: 'Open now' };
  return { status: 'ENDED', label: 'Missed' };
}
