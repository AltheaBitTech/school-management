import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Exam,
  ExamAttempt,
  ExamAttemptStatus,
  ExamProctorEventType,
  ExamQuestionType,
  ExamReviewOutcome,
  ExamStatus,
  Prisma,
} from '@prisma/client';
import { AuthenticatedUser } from '../auth/types/authenticated-user.types';
import { PrismaService } from '../prisma/prisma.service';
import { StudentContextService } from '../student-self/student-context.service';
import {
  EXAM_DEADLINE_GRACE_MS,
  EXAM_ERROR_CODES,
  EXAM_FINALIZE_TX_OPTIONS,
  EXAM_VIOLATION_EVENT_TYPES,
} from './constants/exam.constants';
import {
  ExamSessionDto,
  ProctorEventDto,
  ReportProctorEventsDto,
  SaveExamAnswerDto,
  StartExamAttemptDto,
} from './dto/exam-attempt.dto';
import { ExamEligibilityService, StudentPlacement } from './exam-eligibility.service';
import { ExamGradingService } from './exam-grading.service';
import { decimalToNumber, examPhase } from './exam.mapper';
import { isSingleAnswerType } from './utils/exam-question-rules.util';
import { createSessionToken, sessionTokenMatches } from './utils/exam-session-token.util';
import { shuffled } from './utils/shuffle.util';

interface ClientMeta {
  ipAddress?: string;
  userAgent?: string;
}

type AttemptWithExam = ExamAttempt & { exam: Exam };

const FINISHED_STATUSES: ExamAttemptStatus[] = [
  ExamAttemptStatus.SUBMITTED,
  ExamAttemptStatus.AUTO_SUBMITTED,
  ExamAttemptStatus.TERMINATED,
];

@Injectable()
export class ExamAttemptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly studentContext: StudentContextService,
    private readonly eligibility: ExamEligibilityService,
    private readonly grading: ExamGradingService,
  ) {}

  /** Exams assigned to the student (published or archived), plus any exam they already sat. */
  async listForStudent(user: AuthenticatedUser) {
    const student = await this.resolvePlacement(user);
    await this.grading.finalizeExpired(user.organizationId, { studentId: student.id });
    const exams = await this.prisma.exam.findMany({
      where: {
        organizationId: user.organizationId,
        status: { in: [ExamStatus.PUBLISHED, ExamStatus.ARCHIVED] },
        OR: [this.eligibility.examTargetFilter(student), { attempts: { some: { studentId: student.id } } }],
      },
      include: {
        attempts: { where: { studentId: student.id } },
        _count: { select: { questions: true } },
      },
      orderBy: { startAt: 'desc' },
      take: 200,
    });
    return {
      data: exams.map((exam) => this.toStudentExamDto(exam, exam.attempts[0] ?? null, exam._count.questions)),
    };
  }

  async getForStudent(user: AuthenticatedUser, examId: string) {
    const student = await this.resolvePlacement(user);
    await this.grading.finalizeExpired(user.organizationId, { studentId: student.id, examId });
    const { exam, attempt } = await this.loadVisibleExam(user.organizationId, examId, student);
    const questionCount = await this.prisma.examQuestion.count({ where: { organizationId: user.organizationId, examId } });
    return { data: this.toStudentExamDto(exam, attempt, questionCount) };
  }

  /**
   * Starts the attempt, or resumes it. Resuming from a tab that does not hold the current token
   * (another device, another tab, cleared storage) issues a new token — the old tab is locked
   * out — and records SESSION_REPLACED as a violation.
   */
  async start(user: AuthenticatedUser, examId: string, dto: StartExamAttemptDto, meta: ClientMeta) {
    const student = await this.resolvePlacement(user);
    const organizationId = user.organizationId;
    await this.grading.finalizeExpired(organizationId, { studentId: student.id, examId });
    const { exam, attempt: existing } = await this.loadVisibleExam(organizationId, examId, student);

    if (existing) {
      if (existing.status !== ExamAttemptStatus.IN_PROGRESS) throw this.attemptClosed(existing.status);
      return this.resume(organizationId, { ...existing, exam }, dto.resumeToken, meta);
    }

    const now = new Date();
    if (exam.status !== ExamStatus.PUBLISHED || now < exam.startAt || now >= exam.endAt) {
      throw new ConflictException({
        code: EXAM_ERROR_CODES.NOT_OPEN,
        message: now < exam.startAt ? 'This exam has not started yet' : 'This exam is closed',
      });
    }

    const questions = await this.prisma.examQuestion.findMany({
      where: { organizationId, examId },
      orderBy: { position: 'asc' },
      include: { options: { orderBy: { position: 'asc' }, select: { id: true } } },
    });
    const ordered = exam.shuffleQuestions ? shuffled(questions) : questions;
    const optionOrder = Object.fromEntries(
      questions.map((question) => {
        const ids = question.options.map((option) => option.id);
        const keepOrder = !exam.shuffleOptions || question.type === ExamQuestionType.TRUE_FALSE;
        return [question.id, keepOrder ? ids : shuffled(ids)];
      }),
    );
    const deadlineAt = new Date(Math.min(now.getTime() + exam.durationMinutes * 60_000, exam.endAt.getTime()));
    const session = createSessionToken();

    try {
      const attempt = await this.prisma.examAttempt.create({
        data: {
          organizationId,
          examId,
          studentId: student.id,
          startedAt: now,
          deadlineAt,
          sessionTokenHash: session.hash,
          questionOrder: ordered.map((question) => question.id),
          optionOrder,
          lastHeartbeatAt: now,
          ipAddress: meta.ipAddress?.slice(0, 100) ?? null,
          userAgent: meta.userAgent?.slice(0, 500) ?? null,
        },
      });
      return this.paper(organizationId, { ...attempt, exam }, session.token);
    } catch (error) {
      // Two tabs pressed "Start" together: the loser resumes the winner's attempt.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const winner = await this.prisma.examAttempt.findFirstOrThrow({
          where: { organizationId, examId, studentId: student.id },
        });
        return this.resume(organizationId, { ...winner, exam }, undefined, meta);
      }
      throw error;
    }
  }

  async saveAnswer(user: AuthenticatedUser, attemptId: string, questionId: string, dto: SaveExamAnswerDto) {
    const attempt = await this.openAttempt(user, attemptId, dto.sessionToken);
    const organizationId = user.organizationId;
    if (!attempt.questionOrder.includes(questionId)) throw this.invalidAnswer('This question is not part of your exam');

    const question = await this.prisma.examQuestion.findFirst({
      where: { id: questionId, organizationId, examId: attempt.examId },
      include: { options: { select: { id: true } } },
    });
    if (!question) throw this.invalidAnswer('This question is not part of your exam');

    const selected = [...new Set(dto.selectedOptionIds)];
    const validIds = new Set(question.options.map((option) => option.id));
    if (selected.some((id) => !validIds.has(id))) throw this.invalidAnswer('Selected option does not belong to this question');
    if (isSingleAnswerType(question.type) && selected.length > 1) throw this.invalidAnswer('Choose only one option');

    const answeredCount = await this.prisma.$transaction(async (tx) => {
      // Lock the attempt before touching answers: finalize locks attempt → answers, so taking the
      // same order here avoids deadlocks with a concurrent submit, and the re-check stops an answer
      // from landing after the attempt was closed.
      await tx.$queryRaw`SELECT id FROM "ExamAttempt" WHERE id = ${attemptId}::uuid FOR UPDATE`;
      const current = await tx.examAttempt.findFirstOrThrow({
        where: { id: attemptId, organizationId },
        select: { status: true },
      });
      if (current.status !== ExamAttemptStatus.IN_PROGRESS) throw this.attemptClosed(current.status);

      if (selected.length === 0) {
        await tx.examAnswer.deleteMany({ where: { organizationId, attemptId, questionId } });
      } else {
        await tx.examAnswer.upsert({
          where: { attemptId_questionId: { attemptId, questionId } },
          create: { organizationId, attemptId, questionId, selectedOptionIds: selected },
          update: { selectedOptionIds: selected },
        });
      }
      const count = await tx.examAnswer.count({ where: { organizationId, attemptId } });
      await tx.examAttempt.update({
        where: { id: attemptId },
        data: { answeredCount: count, lastHeartbeatAt: new Date() },
      });
      return count;
      // The attempt lock can be held by a finalize that is grading; wait for it like a finalize would.
    }, EXAM_FINALIZE_TX_OPTIONS);
    return { data: { questionId, selectedOptionIds: selected, answeredCount } };
  }

  async heartbeat(user: AuthenticatedUser, attemptId: string, dto: ExamSessionDto) {
    const attempt = await this.openAttempt(user, attemptId, dto.sessionToken);
    await this.prisma.examAttempt.update({ where: { id: attempt.id }, data: { lastHeartbeatAt: new Date() } });
    return { data: this.attemptState(attempt) };
  }

  /**
   * Records proctoring events. Violations are counted under a row lock so concurrent batches
   * cannot both slip under the limit; reaching the limit ends the attempt.
   */
  async reportEvents(user: AuthenticatedUser, attemptId: string, dto: ReportProctorEventsDto) {
    const attempt = await this.openAttempt(user, attemptId, dto.sessionToken);
    const organizationId = user.organizationId;
    const now = new Date();

    const state = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ExamAttempt" WHERE id = ${attemptId}::uuid FOR UPDATE`;
      const current = await tx.examAttempt.findFirstOrThrow({ where: { id: attemptId, organizationId } });
      if (current.status !== ExamAttemptStatus.IN_PROGRESS) return current;

      const violations = dto.events.filter((event) => EXAM_VIOLATION_EVENT_TYPES.has(event.type)).length;
      await tx.examProctorEvent.createMany({
        data: dto.events.map((event) => this.eventRow(organizationId, current, event, now)),
      });
      const violationCount = current.violationCount + violations;
      const updated = await tx.examAttempt.update({
        where: { id: attemptId },
        data: { violationCount, lastHeartbeatAt: now },
      });

      const limit = attempt.exam.violationLimit;
      if (violations > 0 && limit !== null && violationCount >= limit) {
        await this.grading.finalize(tx, organizationId, attemptId, {
          status: ExamAttemptStatus.TERMINATED,
          submittedAt: now,
          terminatedReason: `Reached the limit of ${limit} proctoring violations`,
        });
        return tx.examAttempt.findFirstOrThrow({ where: { id: attemptId, organizationId } });
      }
      return updated;
    }, EXAM_FINALIZE_TX_OPTIONS);

    return { data: this.attemptState({ ...state, exam: attempt.exam }) };
  }

  async submit(user: AuthenticatedUser, attemptId: string, dto: ExamSessionDto) {
    const attempt = await this.openAttempt(user, attemptId, dto.sessionToken);
    const now = new Date();
    await this.prisma.$transaction((tx) =>
      this.grading.finalize(tx, user.organizationId, attemptId, {
        status: ExamAttemptStatus.SUBMITTED,
        submittedAt: now < attempt.deadlineAt ? now : attempt.deadlineAt,
      }),
      EXAM_FINALIZE_TX_OPTIONS,
    );
    const closed = await this.prisma.examAttempt.findFirstOrThrow({
      where: { id: attemptId, organizationId: user.organizationId },
    });
    return { data: this.attemptState({ ...closed, exam: attempt.exam }) };
  }

  /** Released results, with the correct answers and explanations. Misconduct withholds the score. */
  async getResult(user: AuthenticatedUser, examId: string) {
    const student = await this.resolvePlacement(user);
    const organizationId = user.organizationId;
    await this.grading.finalizeExpired(organizationId, { studentId: student.id, examId });
    const { exam, attempt } = await this.loadVisibleExam(organizationId, examId, student);
    if (!exam.resultsPublishedAt) {
      throw new ForbiddenException({ code: EXAM_ERROR_CODES.RESULTS_NOT_RELEASED, message: 'Results have not been released yet' });
    }
    if (!attempt || attempt.status === ExamAttemptStatus.IN_PROGRESS) {
      return { data: { examId, title: exam.title, attempted: false as const } };
    }
    if (attempt.reviewOutcome === ExamReviewOutcome.MISCONDUCT) {
      return {
        data: {
          examId,
          title: exam.title,
          attempted: true as const,
          withheld: true as const,
          reviewNote: attempt.reviewNote,
        },
      };
    }

    const [questions, answers] = await Promise.all([
      this.prisma.examQuestion.findMany({
        where: { organizationId, examId },
        orderBy: { position: 'asc' },
        include: { options: { orderBy: { position: 'asc' } } },
      }),
      this.prisma.examAnswer.findMany({ where: { organizationId, attemptId: attempt.id } }),
    ]);
    const answerByQuestion = new Map(answers.map((answer) => [answer.questionId, answer]));
    const score = decimalToNumber(attempt.score) ?? 0;
    const passMarks = decimalToNumber(exam.passMarks);

    return {
      data: {
        examId,
        title: exam.title,
        attempted: true as const,
        withheld: false as const,
        status: attempt.status,
        score,
        totalMarks: exam.totalMarks.toNumber(),
        passMarks,
        passed: passMarks === null ? null : score >= passMarks,
        correctCount: attempt.correctCount ?? 0,
        questionCount: questions.length,
        submittedAt: attempt.submittedAt?.toISOString() ?? null,
        questions: questions.map((question) => {
          const answer = answerByQuestion.get(question.id);
          return {
            id: question.id,
            position: question.position,
            type: question.type,
            text: question.text,
            marks: question.marks.toNumber(),
            explanation: question.explanation,
            selectedOptionIds: answer?.selectedOptionIds ?? [],
            isCorrect: answer?.isCorrect ?? null,
            marksAwarded: decimalToNumber(answer?.marksAwarded ?? null) ?? 0,
            options: question.options.map((option) => ({ id: option.id, text: option.text, isCorrect: option.isCorrect })),
          };
        }),
      },
    };
  }

  private async resume(organizationId: string, attempt: AttemptWithExam, resumeToken: string | undefined, meta: ClientMeta) {
    if (resumeToken && sessionTokenMatches(resumeToken, attempt.sessionTokenHash)) {
      await this.prisma.examAttempt.update({ where: { id: attempt.id }, data: { lastHeartbeatAt: new Date() } });
      return this.paper(organizationId, attempt, resumeToken);
    }

    const session = createSessionToken();
    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.examProctorEvent.create({
        data: {
          organizationId,
          examId: attempt.examId,
          attemptId: attempt.id,
          type: ExamProctorEventType.SESSION_REPLACED,
          occurredAt: now,
          isViolation: true,
          details: {
            ipAddress: meta.ipAddress?.slice(0, 100) ?? null,
            userAgent: meta.userAgent?.slice(0, 300) ?? null,
          },
        },
      });
      return tx.examAttempt.update({
        where: { id: attempt.id },
        data: {
          sessionTokenHash: session.hash,
          violationCount: { increment: 1 },
          lastHeartbeatAt: now,
        },
      });
    });

    const limit = attempt.exam.violationLimit;
    if (limit !== null && updated.violationCount >= limit) {
      await this.prisma.$transaction((tx) =>
        this.grading.finalize(tx, organizationId, attempt.id, {
          status: ExamAttemptStatus.TERMINATED,
          submittedAt: now,
          terminatedReason: `Reached the limit of ${limit} proctoring violations`,
        }),
        EXAM_FINALIZE_TX_OPTIONS,
      );
      throw this.attemptClosed(ExamAttemptStatus.TERMINATED);
    }
    return this.paper(organizationId, { ...updated, exam: attempt.exam }, session.token);
  }

  /** The question paper for an attempt: attempt order, no correct answers. */
  private async paper(organizationId: string, attempt: AttemptWithExam, sessionToken: string) {
    const [questions, answers] = await Promise.all([
      this.prisma.examQuestion.findMany({
        where: { organizationId, examId: attempt.examId },
        include: { options: { select: { id: true, text: true } } },
      }),
      this.prisma.examAnswer.findMany({
        where: { organizationId, attemptId: attempt.id },
        select: { questionId: true, selectedOptionIds: true },
      }),
    ]);
    const byId = new Map(questions.map((question) => [question.id, question]));
    const optionOrder = (attempt.optionOrder ?? {}) as Record<string, string[]>;

    return {
      data: {
        sessionToken,
        attempt: this.attemptState(attempt),
        exam: {
          id: attempt.exam.id,
          title: attempt.exam.title,
          subject: attempt.exam.subject,
          instructions: attempt.exam.instructions,
          totalMarks: attempt.exam.totalMarks.toNumber(),
          requireFullscreen: attempt.exam.requireFullscreen,
          requireWebcam: attempt.exam.requireWebcam,
          violationLimit: attempt.exam.violationLimit,
        },
        questions: attempt.questionOrder
          .map((id) => byId.get(id))
          .filter((question): question is NonNullable<typeof question> => Boolean(question))
          .map((question, index) => {
            const options = new Map(question.options.map((option) => [option.id, option]));
            const order = optionOrder[question.id] ?? question.options.map((option) => option.id);
            return {
              id: question.id,
              number: index + 1,
              type: question.type,
              text: question.text,
              marks: question.marks.toNumber(),
              negativeMarks: question.negativeMarks.toNumber(),
              options: order
                .map((id) => options.get(id))
                .filter((option): option is { id: string; text: string } => Boolean(option)),
            };
          }),
        answers: Object.fromEntries(answers.map((answer) => [answer.questionId, answer.selectedOptionIds])),
      },
    };
  }

  private attemptState(attempt: AttemptWithExam) {
    return {
      id: attempt.id,
      examId: attempt.examId,
      status: attempt.status,
      startedAt: attempt.startedAt.toISOString(),
      deadlineAt: attempt.deadlineAt.toISOString(),
      submittedAt: attempt.submittedAt?.toISOString() ?? null,
      answeredCount: attempt.answeredCount,
      violationCount: attempt.violationCount,
      violationLimit: attempt.exam.violationLimit,
      terminatedReason: attempt.terminatedReason,
      serverNow: new Date().toISOString(),
    };
  }

  /** An attempt the caller owns, holds the current session for, and that is still open. */
  private async openAttempt(user: AuthenticatedUser, attemptId: string, sessionToken: string): Promise<AttemptWithExam> {
    const student = await this.studentContext.resolveStudentProfile(user);
    const attempt = await this.prisma.examAttempt.findFirst({
      where: { id: attemptId, organizationId: user.organizationId, studentId: student.id },
      include: { exam: true },
    });
    if (!attempt) {
      throw new NotFoundException({ code: EXAM_ERROR_CODES.ATTEMPT_NOT_FOUND, message: 'Exam attempt not found' });
    }
    if (attempt.status !== ExamAttemptStatus.IN_PROGRESS) throw this.attemptClosed(attempt.status);
    if (!sessionTokenMatches(sessionToken, attempt.sessionTokenHash)) {
      throw new ConflictException({
        code: EXAM_ERROR_CODES.SESSION_REPLACED,
        message: 'This exam was opened in another tab or device. Continue there.',
      });
    }
    if (Date.now() > attempt.deadlineAt.getTime() + EXAM_DEADLINE_GRACE_MS) {
      await this.prisma.$transaction((tx) =>
        this.grading.finalize(tx, user.organizationId, attempt.id, {
          status: ExamAttemptStatus.AUTO_SUBMITTED,
          submittedAt: attempt.deadlineAt,
        }),
        EXAM_FINALIZE_TX_OPTIONS,
      );
      throw this.attemptClosed(ExamAttemptStatus.AUTO_SUBMITTED);
    }
    return attempt;
  }

  /** The exam if the student is assigned to it or already has an attempt; 404 otherwise. */
  private async loadVisibleExam(organizationId: string, examId: string, student: StudentPlacement) {
    const exam = await this.prisma.exam.findFirst({
      where: { id: examId, organizationId, status: { in: [ExamStatus.PUBLISHED, ExamStatus.ARCHIVED] } },
      include: { targets: true, attempts: { where: { studentId: student.id } } },
    });
    const attempt = exam?.attempts[0] ?? null;
    if (!exam || (!attempt && !this.eligibility.isCovered(student, exam.targets))) {
      throw new NotFoundException({ code: EXAM_ERROR_CODES.EXAM_NOT_FOUND, message: 'Exam not found' });
    }
    return { exam, attempt };
  }

  private async resolvePlacement(user: AuthenticatedUser): Promise<StudentPlacement> {
    const student = await this.studentContext.resolveStudentProfile(user);
    const section = student.sectionId
      ? await this.prisma.section.findFirst({
          where: { id: student.sectionId, organizationId: user.organizationId },
          select: { classId: true },
        })
      : null;
    return { id: student.id, sectionId: student.sectionId, classId: section?.classId ?? null };
  }

  private toStudentExamDto(exam: Exam, attempt: ExamAttempt | null, questionCount: number) {
    const phase = examPhase(exam);
    const finished = attempt ? FINISHED_STATUSES.includes(attempt.status) : false;
    return {
      id: exam.id,
      title: exam.title,
      subject: exam.subject,
      instructions: exam.instructions,
      phase,
      startAt: exam.startAt.toISOString(),
      endAt: exam.endAt.toISOString(),
      durationMinutes: exam.durationMinutes,
      totalMarks: exam.totalMarks.toNumber(),
      passMarks: decimalToNumber(exam.passMarks),
      questionCount,
      requireFullscreen: exam.requireFullscreen,
      requireWebcam: exam.requireWebcam,
      violationLimit: exam.violationLimit,
      canStart: phase === 'LIVE' && (!attempt || attempt.status === ExamAttemptStatus.IN_PROGRESS),
      resultAvailable: Boolean(exam.resultsPublishedAt) && finished,
      attempt: attempt
        ? {
            id: attempt.id,
            status: attempt.status,
            startedAt: attempt.startedAt.toISOString(),
            deadlineAt: attempt.deadlineAt.toISOString(),
            submittedAt: attempt.submittedAt?.toISOString() ?? null,
            terminatedReason: attempt.terminatedReason,
          }
        : null,
    };
  }

  private eventRow(organizationId: string, attempt: ExamAttempt, event: ProctorEventDto, now: Date) {
    const reported = new Date(event.occurredAt).getTime();
    const occurredAt = new Date(Math.min(Math.max(reported, attempt.startedAt.getTime()), now.getTime()));
    return {
      organizationId,
      examId: attempt.examId,
      attemptId: attempt.id,
      type: event.type,
      occurredAt,
      isViolation: EXAM_VIOLATION_EVENT_TYPES.has(event.type),
      details: sanitizeDetails(event.details),
    };
  }

  private attemptClosed(status: ExamAttemptStatus): ConflictException {
    const messages: Record<ExamAttemptStatus, string> = {
      IN_PROGRESS: 'This attempt is still in progress',
      SUBMITTED: 'You have already submitted this exam',
      AUTO_SUBMITTED: 'Time is up. Your answers were submitted automatically.',
      TERMINATED: 'This attempt was ended by the proctoring rules or an invigilator',
    };
    return new ConflictException({ code: EXAM_ERROR_CODES.ATTEMPT_CLOSED, message: messages[status], status });
  }

  private invalidAnswer(message: string) {
    return new BadRequestException({ code: EXAM_ERROR_CODES.INVALID_ANSWER, message });
  }
}

/** Keep a few short scalar fields only — the client controls this payload. */
function sanitizeDetails(details: Record<string, unknown> | undefined): Prisma.InputJsonValue | undefined {
  if (!details) return undefined;
  const clean: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(details).slice(0, 8)) {
    const safeKey = key.slice(0, 40);
    if (typeof value === 'string') clean[safeKey] = value.slice(0, 200);
    else if (typeof value === 'number' && Number.isFinite(value)) clean[safeKey] = value;
    else if (typeof value === 'boolean') clean[safeKey] = value;
  }
  return Object.keys(clean).length ? clean : undefined;
}
