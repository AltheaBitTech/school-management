import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ExamAttemptStatus, ExamReviewOutcome, Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../auth/types/authenticated-user.types';
import { buildPaginationMeta } from '../common/dto/pagination-query.dto';
import { PrismaService } from '../prisma/prisma.service';
import { EXAM_ERROR_CODES, EXAM_FINALIZE_TX_OPTIONS, EXAM_MAX_ROSTER, EXAM_ONLINE_WINDOW_MS } from './constants/exam.constants';
import { ListExamRosterQueryDto, ReviewExamAttemptDto, TerminateExamAttemptDto } from './dto/exam.dto';
import { ExamEligibilityService } from './exam-eligibility.service';
import { ExamGradingService } from './exam-grading.service';
import { decimalToNumber, examPhase, studentName } from './exam.mapper';

const studentSelect = {
  id: true,
  firstName: true,
  lastName: true,
  displayName: true,
  studentCode: true,
  sectionRef: { select: { name: true, academicUnit: { select: { name: true } } } },
} satisfies Prisma.StudentSelect;

type RosterStudent = Prisma.StudentGetPayload<{ select: typeof studentSelect }>;

export type RosterState = 'NOT_STARTED' | ExamAttemptStatus;

@Injectable()
export class ExamMonitoringService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eligibility: ExamEligibilityService,
    private readonly grading: ExamGradingService,
  ) {}

  /**
   * Live roster: every assigned student (started or not) plus anyone who has an attempt,
   * with progress, online state and violation counts. Polled by the monitor screen.
   */
  async roster(organizationId: string, examId: string, query: ListExamRosterQueryDto) {
    await this.grading.finalizeExpired(organizationId, { examId });
    const exam = await this.prisma.exam.findFirst({
      where: { id: examId, organizationId },
      include: { targets: true },
    });
    if (!exam) throw this.examNotFound();

    const studentWhere = this.eligibility.studentWhere(organizationId, exam.targets);
    const [eligible, attempts, recentEvents] = await Promise.all([
      studentWhere
        ? this.prisma.student.findMany({ where: studentWhere, select: studentSelect, take: EXAM_MAX_ROSTER })
        : Promise.resolve([] as RosterStudent[]),
      this.prisma.examAttempt.findMany({
        where: { organizationId, examId },
        include: { student: { select: studentSelect } },
      }),
      this.prisma.examProctorEvent.findMany({
        where: { organizationId, examId, isViolation: true },
        orderBy: { receivedAt: 'desc' },
        take: 20,
        include: { attempt: { select: { id: true, student: { select: studentSelect } } } },
      }),
    ]);

    const now = Date.now();
    const attemptByStudent = new Map(attempts.map((attempt) => [attempt.studentId, attempt]));
    const students = new Map<string, RosterStudent>(eligible.map((student) => [student.id, student]));
    for (const attempt of attempts) students.set(attempt.studentId, attempt.student);

    const rows = [...students.values()].map((student) => {
      const attempt = attemptByStudent.get(student.id) ?? null;
      const state: RosterState = attempt?.status ?? 'NOT_STARTED';
      return {
        studentId: student.id,
        studentName: studentName(student),
        studentCode: student.studentCode,
        groupLabel: groupLabel(student),
        state,
        online:
          state === ExamAttemptStatus.IN_PROGRESS &&
          Boolean(attempt?.lastHeartbeatAt && now - attempt.lastHeartbeatAt.getTime() < EXAM_ONLINE_WINDOW_MS),
        attemptId: attempt?.id ?? null,
        startedAt: attempt?.startedAt.toISOString() ?? null,
        deadlineAt: attempt?.deadlineAt.toISOString() ?? null,
        submittedAt: attempt?.submittedAt?.toISOString() ?? null,
        lastSeenAt: attempt?.lastHeartbeatAt?.toISOString() ?? null,
        answeredCount: attempt?.answeredCount ?? 0,
        violationCount: attempt?.violationCount ?? 0,
        score: decimalToNumber(attempt?.score ?? null),
        reviewOutcome: attempt?.reviewOutcome ?? null,
      };
    });

    const summary = {
      assigned: rows.length,
      notStarted: rows.filter((row) => row.state === 'NOT_STARTED').length,
      inProgress: rows.filter((row) => row.state === ExamAttemptStatus.IN_PROGRESS).length,
      online: rows.filter((row) => row.online).length,
      finished: rows.filter((row) => row.state === ExamAttemptStatus.SUBMITTED || row.state === ExamAttemptStatus.AUTO_SUBMITTED).length,
      terminated: rows.filter((row) => row.state === ExamAttemptStatus.TERMINATED).length,
      flagged: rows.filter((row) => row.violationCount > 0 && row.reviewOutcome !== ExamReviewOutcome.CLEARED).length,
      rosterTruncated: eligible.length >= EXAM_MAX_ROSTER,
    };

    const filtered = rows.filter((row) => {
      switch (query.filter) {
        case 'NOT_STARTED':
          return row.state === 'NOT_STARTED';
        case 'IN_PROGRESS':
          return row.state === ExamAttemptStatus.IN_PROGRESS;
        case 'FINISHED':
          return row.state === ExamAttemptStatus.SUBMITTED || row.state === ExamAttemptStatus.AUTO_SUBMITTED;
        case 'TERMINATED':
          return row.state === ExamAttemptStatus.TERMINATED;
        case 'FLAGGED':
          return row.violationCount > 0 || row.reviewOutcome === ExamReviewOutcome.MISCONDUCT;
        default:
          return true;
      }
    });
    const byName = (a: (typeof rows)[number], b: (typeof rows)[number]) => a.studentName.localeCompare(b.studentName);
    filtered.sort((a, b) => {
      if (query.sort === 'name') return byName(a, b);
      if (query.sort === 'score') return (b.score ?? -Infinity) - (a.score ?? -Infinity) || byName(a, b);
      return b.violationCount - a.violationCount || byName(a, b);
    });
    const start = (query.page - 1) * query.pageSize;

    return {
      data: filtered.slice(start, start + query.pageSize),
      meta: buildPaginationMeta(query.page, query.pageSize, filtered.length),
      summary,
      exam: {
        id: exam.id,
        title: exam.title,
        phase: examPhase(exam),
        totalMarks: exam.totalMarks.toNumber(),
        passMarks: decimalToNumber(exam.passMarks),
        violationLimit: exam.violationLimit,
        resultsPublishedAt: exam.resultsPublishedAt?.toISOString() ?? null,
      },
      recentViolations: recentEvents.map((event) => ({
        id: event.id,
        type: event.type,
        occurredAt: event.occurredAt.toISOString(),
        attemptId: event.attemptId,
        studentName: studentName(event.attempt.student),
      })),
      serverNow: new Date(now).toISOString(),
    };
  }

  async attemptDetail(organizationId: string, examId: string, attemptId: string) {
    await this.grading.finalizeExpired(organizationId, { examId });
    const attempt = await this.prisma.examAttempt.findFirst({
      where: { id: attemptId, organizationId, examId },
      include: {
        exam: true,
        student: { select: studentSelect },
        terminatedBy: { select: { email: true } },
        reviewedBy: { select: { email: true } },
        proctorEvents: { orderBy: { occurredAt: 'asc' }, take: 1000 },
        answers: { select: { questionId: true, isCorrect: true, marksAwarded: true } },
      },
    });
    if (!attempt) throw this.attemptNotFound();

    const eventCounts: Record<string, number> = {};
    for (const event of attempt.proctorEvents) eventCounts[event.type] = (eventCounts[event.type] ?? 0) + 1;

    return {
      data: {
        id: attempt.id,
        examId: attempt.examId,
        examTitle: attempt.exam.title,
        totalMarks: attempt.exam.totalMarks.toNumber(),
        violationLimit: attempt.exam.violationLimit,
        student: {
          id: attempt.student.id,
          name: studentName(attempt.student),
          studentCode: attempt.student.studentCode,
          groupLabel: groupLabel(attempt.student),
        },
        status: attempt.status,
        online:
          attempt.status === ExamAttemptStatus.IN_PROGRESS &&
          Boolean(attempt.lastHeartbeatAt && Date.now() - attempt.lastHeartbeatAt.getTime() < EXAM_ONLINE_WINDOW_MS),
        startedAt: attempt.startedAt.toISOString(),
        deadlineAt: attempt.deadlineAt.toISOString(),
        submittedAt: attempt.submittedAt?.toISOString() ?? null,
        lastSeenAt: attempt.lastHeartbeatAt?.toISOString() ?? null,
        questionCount: attempt.questionOrder.length,
        answeredCount: attempt.answeredCount,
        correctCount: attempt.correctCount,
        score: decimalToNumber(attempt.score),
        violationCount: attempt.violationCount,
        ipAddress: attempt.ipAddress,
        userAgent: attempt.userAgent,
        terminatedReason: attempt.terminatedReason,
        terminatedBy: attempt.terminatedBy?.email ?? null,
        reviewOutcome: attempt.reviewOutcome,
        reviewNote: attempt.reviewNote,
        reviewedBy: attempt.reviewedBy?.email ?? null,
        reviewedAt: attempt.reviewedAt?.toISOString() ?? null,
        eventCounts,
        events: attempt.proctorEvents.map((event) => ({
          id: event.id,
          type: event.type,
          isViolation: event.isViolation,
          occurredAt: event.occurredAt.toISOString(),
          receivedAt: event.receivedAt.toISOString(),
          details: event.details,
        })),
      },
    };
  }

  async terminate(organizationId: string, examId: string, attemptId: string, actor: AuthenticatedUser, dto: TerminateExamAttemptDto) {
    await this.prisma.$transaction(async (tx) => {
      const attempt = await tx.examAttempt.findFirst({ where: { id: attemptId, organizationId, examId } });
      if (!attempt) throw this.attemptNotFound();
      const ended = await this.grading.finalize(tx, organizationId, attemptId, {
        status: ExamAttemptStatus.TERMINATED,
        submittedAt: new Date(),
        terminatedReason: dto.reason,
        terminatedByUserId: actor.userId,
      });
      if (!ended) {
        throw new ConflictException({
          code: EXAM_ERROR_CODES.ATTEMPT_CLOSED,
          message: 'This attempt has already finished',
        });
      }
    }, EXAM_FINALIZE_TX_OPTIONS);
    return this.attemptDetail(organizationId, examId, attemptId);
  }

  /** Records the invigilator's decision. A misconduct outcome withholds the student's result. */
  async review(organizationId: string, examId: string, attemptId: string, actor: AuthenticatedUser, dto: ReviewExamAttemptDto) {
    const attempt = await this.prisma.examAttempt.findFirst({ where: { id: attemptId, organizationId, examId } });
    if (!attempt) throw this.attemptNotFound();
    if (attempt.status === ExamAttemptStatus.IN_PROGRESS) {
      throw new ConflictException({
        code: EXAM_ERROR_CODES.ATTEMPT_IN_PROGRESS,
        message: 'Review the attempt after it finishes, or end it first',
      });
    }
    await this.prisma.examAttempt.update({
      where: { id: attemptId },
      data: {
        reviewOutcome: dto.outcome,
        reviewNote: dto.note?.trim() || null,
        reviewedByUserId: actor.userId,
        reviewedAt: new Date(),
      },
    });
    return this.attemptDetail(organizationId, examId, attemptId);
  }

  private examNotFound() {
    return new NotFoundException({ code: EXAM_ERROR_CODES.EXAM_NOT_FOUND, message: 'Exam not found' });
  }

  private attemptNotFound() {
    return new NotFoundException({ code: EXAM_ERROR_CODES.ATTEMPT_NOT_FOUND, message: 'Exam attempt not found' });
  }
}

function groupLabel(student: RosterStudent): string | null {
  return student.sectionRef ? `${student.sectionRef.academicUnit.name} – ${student.sectionRef.name}` : null;
}
