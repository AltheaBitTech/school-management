import { Exam, ExamStatus, Prisma } from '@prisma/client';

export const examDetailInclude = {
  questions: {
    orderBy: { position: 'asc' as const },
    include: { options: { orderBy: { position: 'asc' as const } } },
  },
  targets: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      academicUnit: { select: { id: true, name: true } },
      section: { select: { id: true, name: true, academicUnit: { select: { name: true } } } },
      student: { select: { id: true, firstName: true, lastName: true, displayName: true, studentCode: true } },
    },
  },
  _count: { select: { questions: true, attempts: true } },
} satisfies Prisma.ExamInclude;

export type ExamWithDetail = Prisma.ExamGetPayload<{ include: typeof examDetailInclude }>;
type ExamWithCounts = Exam & { _count: { questions: number; attempts: number } };

export type ExamPhase = 'DRAFT' | 'UPCOMING' | 'LIVE' | 'ENDED' | 'CANCELLED' | 'ARCHIVED';

/** Where a published exam is in its window. */
export function examPhase(exam: Pick<Exam, 'status' | 'startAt' | 'endAt'>, now = new Date()): ExamPhase {
  if (exam.status !== ExamStatus.PUBLISHED) return exam.status;
  if (now < exam.startAt) return 'UPCOMING';
  if (now < exam.endAt) return 'LIVE';
  return 'ENDED';
}

export function studentName(student: { firstName: string; lastName: string; displayName: string | null }): string {
  return student.displayName?.trim() || `${student.firstName} ${student.lastName}`.trim();
}

export const decimalToNumber = (value: Prisma.Decimal | null): number | null =>
  value === null ? null : value.toNumber();

export function toExamSummaryDto(exam: ExamWithCounts) {
  return {
    id: exam.id,
    title: exam.title,
    subject: exam.subject,
    instructions: exam.instructions,
    status: exam.status,
    phase: examPhase(exam),
    startAt: exam.startAt.toISOString(),
    endAt: exam.endAt.toISOString(),
    durationMinutes: exam.durationMinutes,
    totalMarks: exam.totalMarks.toNumber(),
    passMarks: decimalToNumber(exam.passMarks),
    shuffleQuestions: exam.shuffleQuestions,
    shuffleOptions: exam.shuffleOptions,
    requireFullscreen: exam.requireFullscreen,
    requireWebcam: exam.requireWebcam,
    violationLimit: exam.violationLimit,
    questionCount: exam._count.questions,
    attemptCount: exam._count.attempts,
    createdByUserId: exam.createdByUserId,
    publishedAt: exam.publishedAt?.toISOString() ?? null,
    resultsPublishedAt: exam.resultsPublishedAt?.toISOString() ?? null,
    cancelledAt: exam.cancelledAt?.toISOString() ?? null,
    archivedAt: exam.archivedAt?.toISOString() ?? null,
    createdAt: exam.createdAt.toISOString(),
    updatedAt: exam.updatedAt.toISOString(),
  };
}

export function toExamDetailDto(exam: ExamWithDetail, eligibleStudentCount: number) {
  return {
    ...toExamSummaryDto(exam),
    eligibleStudentCount,
    questions: exam.questions.map((question) => ({
      id: question.id,
      position: question.position,
      type: question.type,
      text: question.text,
      marks: question.marks.toNumber(),
      negativeMarks: question.negativeMarks.toNumber(),
      explanation: question.explanation,
      options: question.options.map((option) => ({
        id: option.id,
        text: option.text,
        isCorrect: option.isCorrect,
      })),
    })),
    targets: exam.targets.map((target) => ({
      id: target.id,
      targetType: target.targetType,
      classId: target.classId,
      sectionId: target.sectionId,
      studentId: target.studentId,
      label:
        target.academicUnit?.name ??
        (target.section ? `${target.section.academicUnit.name} – ${target.section.name}` : null) ??
        (target.student ? `${studentName(target.student)} (${target.student.studentCode})` : ''),
    })),
  };
}
