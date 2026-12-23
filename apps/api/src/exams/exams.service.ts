import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Exam,
  ExamAttemptStatus,
  ExamQuestionType,
  ExamStatus,
  ExamTargetType,
  Prisma,
  StudentStatus,
} from '@prisma/client';
import { AuthenticatedUser } from '../auth/types/authenticated-user.types';
import { buildPaginationMeta } from '../common/dto/pagination-query.dto';
import { PrismaService } from '../prisma/prisma.service';
import { EXAM_CANCEL_TX_OPTIONS, EXAM_ERROR_CODES, EXAM_MAX_QUESTIONS } from './constants/exam.constants';
import {
  CreateExamDto,
  ListExamsQueryDto,
  ReorderExamQuestionsDto,
  SetExamTargetsDto,
  UpdateExamDto,
  UpsertExamQuestionDto,
} from './dto/exam.dto';
import { ExamEligibilityService } from './exam-eligibility.service';
import { ExamGradingService } from './exam-grading.service';
import { examDetailInclude, toExamDetailDto, toExamSummaryDto } from './exam.mapper';
import { validateQuestionOptions } from './utils/exam-question-rules.util';

@Injectable()
export class ExamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eligibility: ExamEligibilityService,
    private readonly grading: ExamGradingService,
  ) {}

  async list(organizationId: string, query: ListExamsQueryDto) {
    const where: Prisma.ExamWhereInput = {
      organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { subject: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [exams, total] = await Promise.all([
      this.prisma.exam.findMany({
        where,
        include: { _count: { select: { questions: true, attempts: true } } },
        orderBy: [{ startAt: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.exam.count({ where }),
    ]);
    return {
      data: exams.map(toExamSummaryDto),
      meta: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async get(organizationId: string, examId: string) {
    const exam = await this.prisma.exam.findFirst({
      where: { id: examId, organizationId },
      include: examDetailInclude,
    });
    if (!exam) throw this.examNotFound();
    const studentWhere = this.eligibility.studentWhere(organizationId, exam.targets);
    const eligibleStudentCount = studentWhere ? await this.prisma.student.count({ where: studentWhere }) : 0;
    return toExamDetailDto(exam, eligibleStudentCount);
  }

  /** Released results for one student, for the student profile Results tab. */
  async listStudentResults(organizationId: string, studentId: string) {
    const student = await this.prisma.student.findFirst({
      where: { id: studentId, organizationId },
      select: { id: true },
    });
    if (!student) {
      throw new NotFoundException({ code: 'STUDENT_NOT_FOUND', message: 'Student not found' });
    }
    const attempts = await this.prisma.examAttempt.findMany({
      where: {
        organizationId,
        studentId,
        exam: { resultsPublishedAt: { not: null } },
      },
      orderBy: { submittedAt: 'desc' },
      select: {
        id: true,
        status: true,
        score: true,
        correctCount: true,
        submittedAt: true,
        exam: { select: { id: true, title: true, subject: true, totalMarks: true, passMarks: true, endAt: true } },
      },
    });
    return attempts.map((attempt) => {
      const score = attempt.score === null ? null : Number(attempt.score);
      const passMarks = attempt.exam.passMarks === null ? null : Number(attempt.exam.passMarks);
      return {
        attemptId: attempt.id,
        examId: attempt.exam.id,
        title: attempt.exam.title,
        subject: attempt.exam.subject,
        status: attempt.status,
        score,
        totalMarks: Number(attempt.exam.totalMarks),
        passMarks,
        passed: score !== null && passMarks !== null ? score >= passMarks : null,
        submittedAt: attempt.submittedAt?.toISOString() ?? null,
        examEndedAt: attempt.exam.endAt.toISOString(),
      };
    });
  }

  async create(organizationId: string, actor: AuthenticatedUser, dto: CreateExamDto) {
    const startAt = new Date(dto.startAt);
    const endAt = new Date(dto.endAt);
    this.assertSchedule(startAt, endAt, dto.durationMinutes);
    const exam = await this.prisma.exam.create({
      data: {
        organizationId,
        title: dto.title,
        subject: dto.subject || null,
        instructions: dto.instructions?.trim() || null,
        startAt,
        endAt,
        durationMinutes: dto.durationMinutes,
        passMarks: dto.passMarks ?? null,
        shuffleQuestions: dto.shuffleQuestions ?? true,
        shuffleOptions: dto.shuffleOptions ?? true,
        requireFullscreen: dto.requireFullscreen ?? true,
        requireWebcam: dto.requireWebcam ?? false,
        violationLimit: dto.violationLimit ?? null,
        createdByUserId: actor.userId,
      },
    });
    return this.get(organizationId, exam.id);
  }

  async update(organizationId: string, examId: string, dto: UpdateExamDto) {
    await this.prisma.$transaction(async (tx) => {
      const exam = await this.lockExam(tx, organizationId, examId);
      this.assertDraft(exam);
      const startAt = dto.startAt ? new Date(dto.startAt) : exam.startAt;
      const endAt = dto.endAt ? new Date(dto.endAt) : exam.endAt;
      this.assertSchedule(startAt, endAt, dto.durationMinutes ?? exam.durationMinutes);
      await tx.exam.update({
        where: { id: examId },
        data: {
          ...(dto.title !== undefined ? { title: dto.title } : {}),
          ...(dto.subject !== undefined ? { subject: dto.subject || null } : {}),
          ...(dto.instructions !== undefined ? { instructions: dto.instructions?.trim() || null } : {}),
          startAt,
          endAt,
          ...(dto.durationMinutes !== undefined ? { durationMinutes: dto.durationMinutes } : {}),
          ...(dto.passMarks !== undefined ? { passMarks: dto.passMarks } : {}),
          ...(dto.shuffleQuestions !== undefined ? { shuffleQuestions: dto.shuffleQuestions } : {}),
          ...(dto.shuffleOptions !== undefined ? { shuffleOptions: dto.shuffleOptions } : {}),
          ...(dto.requireFullscreen !== undefined ? { requireFullscreen: dto.requireFullscreen } : {}),
          ...(dto.requireWebcam !== undefined ? { requireWebcam: dto.requireWebcam } : {}),
          ...(dto.violationLimit !== undefined ? { violationLimit: dto.violationLimit } : {}),
        },
      });
    });
    return this.get(organizationId, examId);
  }

  /** Drafts never had attempts, so deleting one loses no history. */
  async remove(organizationId: string, examId: string) {
    await this.prisma.$transaction(async (tx) => {
      const exam = await this.lockExam(tx, organizationId, examId);
      this.assertDraft(exam);
      await tx.exam.delete({ where: { id: examId } });
    });
    return { data: { id: examId } };
  }

  async addQuestion(organizationId: string, examId: string, dto: UpsertExamQuestionDto) {
    this.assertQuestion(dto);
    await this.prisma.$transaction(async (tx) => {
      const exam = await this.lockExam(tx, organizationId, examId);
      this.assertDraft(exam);
      const count = await tx.examQuestion.count({ where: { organizationId, examId } });
      if (count >= EXAM_MAX_QUESTIONS) {
        throw new BadRequestException({
          code: EXAM_ERROR_CODES.INVALID_QUESTION,
          message: `An exam can have at most ${EXAM_MAX_QUESTIONS} questions`,
        });
      }
      const last = await tx.examQuestion.findFirst({
        where: { organizationId, examId },
        orderBy: { position: 'desc' },
        select: { position: true },
      });
      await tx.examQuestion.create({
        data: {
          organizationId,
          examId,
          position: (last?.position ?? 0) + 1,
          ...this.questionData(dto),
          options: { create: this.optionData(organizationId, dto) },
        },
      });
      await this.recomputeTotalMarks(tx, organizationId, examId);
    });
    return this.get(organizationId, examId);
  }

  async updateQuestion(organizationId: string, examId: string, questionId: string, dto: UpsertExamQuestionDto) {
    this.assertQuestion(dto);
    await this.prisma.$transaction(async (tx) => {
      const exam = await this.lockExam(tx, organizationId, examId);
      this.assertDraft(exam);
      await this.findQuestion(tx, organizationId, examId, questionId);
      await tx.examQuestionOption.deleteMany({ where: { organizationId, questionId } });
      await tx.examQuestion.update({
        where: { id: questionId },
        data: { ...this.questionData(dto), options: { create: this.optionData(organizationId, dto) } },
      });
      await this.recomputeTotalMarks(tx, organizationId, examId);
    });
    return this.get(organizationId, examId);
  }

  async deleteQuestion(organizationId: string, examId: string, questionId: string) {
    await this.prisma.$transaction(async (tx) => {
      const exam = await this.lockExam(tx, organizationId, examId);
      this.assertDraft(exam);
      await this.findQuestion(tx, organizationId, examId, questionId);
      await tx.examQuestion.delete({ where: { id: questionId } });
      await this.recomputeTotalMarks(tx, organizationId, examId);
    });
    return this.get(organizationId, examId);
  }

  async reorderQuestions(organizationId: string, examId: string, dto: ReorderExamQuestionsDto) {
    await this.prisma.$transaction(async (tx) => {
      const exam = await this.lockExam(tx, organizationId, examId);
      this.assertDraft(exam);
      const existing = await tx.examQuestion.findMany({ where: { organizationId, examId }, select: { id: true } });
      const existingIds = new Set(existing.map((question) => question.id));
      const sameSet =
        dto.questionIds.length === existingIds.size &&
        new Set(dto.questionIds).size === existingIds.size &&
        dto.questionIds.every((id) => existingIds.has(id));
      if (!sameSet) {
        throw new BadRequestException({
          code: EXAM_ERROR_CODES.INVALID_QUESTION,
          message: 'Send every question of the exam exactly once',
        });
      }
      for (const [index, id] of dto.questionIds.entries()) {
        await tx.examQuestion.update({ where: { id }, data: { position: index + 1 } });
      }
    });
    return this.get(organizationId, examId);
  }

  /**
   * Replaces who may sit the exam. Allowed until the exam ends, so a late joiner can be added to a
   * published exam. Students who already started keep their attempt even if no longer targeted.
   */
  async setTargets(organizationId: string, examId: string, dto: SetExamTargetsDto) {
    const classIds = [...new Set(dto.classIds)];
    const sectionIds = [...new Set(dto.sectionIds)];
    const studentIds = [...new Set(dto.studentIds)];

    await this.prisma.$transaction(async (tx) => {
      const exam = await this.lockExam(tx, organizationId, examId);
      const editable =
        exam.status === ExamStatus.DRAFT || (exam.status === ExamStatus.PUBLISHED && exam.endAt > new Date());
      if (!editable) {
        throw new ConflictException({
          code: EXAM_ERROR_CODES.NOT_EDITABLE,
          message: 'Assigned students can only change before the exam ends',
        });
      }

      const [classCount, sectionCount, studentCount] = await Promise.all([
        classIds.length ? tx.academicUnit.count({ where: { organizationId, id: { in: classIds } } }) : 0,
        sectionIds.length ? tx.section.count({ where: { organizationId, id: { in: sectionIds } } }) : 0,
        studentIds.length
          ? tx.student.count({ where: { organizationId, id: { in: studentIds }, status: StudentStatus.ACTIVE } })
          : 0,
      ]);
      if (classCount !== classIds.length || sectionCount !== sectionIds.length || studentCount !== studentIds.length) {
        throw new BadRequestException({
          code: EXAM_ERROR_CODES.INVALID_TARGET,
          message: 'Some selected classes, sections or students were not found or are inactive',
        });
      }

      await tx.examTarget.deleteMany({ where: { organizationId, examId } });
      await tx.examTarget.createMany({
        data: [
          ...classIds.map((classId) => ({ organizationId, examId, targetType: ExamTargetType.CLASS, classId })),
          ...sectionIds.map((sectionId) => ({ organizationId, examId, targetType: ExamTargetType.SECTION, sectionId })),
          ...studentIds.map((studentId) => ({ organizationId, examId, targetType: ExamTargetType.STUDENT, studentId })),
        ],
      });
    });
    return this.get(organizationId, examId);
  }

  async publish(organizationId: string, examId: string) {
    await this.prisma.$transaction(async (tx) => {
      const exam = await this.lockExam(tx, organizationId, examId);
      this.assertTransition(exam.status, ExamStatus.PUBLISHED);
      this.assertSchedule(exam.startAt, exam.endAt, exam.durationMinutes);
      const problems: string[] = [];
      if (exam.endAt <= new Date()) problems.push('the end time has already passed');

      const questions = await tx.examQuestion.findMany({
        where: { organizationId, examId },
        include: { options: true },
      });
      if (questions.length === 0) problems.push('add at least one question');
      for (const question of questions) {
        const problem = validateQuestionOptions(question.type, question.options);
        if (problem) problems.push(`question ${question.position}: ${problem.toLowerCase()}`);
      }
      const targetCount = await tx.examTarget.count({ where: { organizationId, examId } });
      if (targetCount === 0) problems.push('assign the exam to at least one class, section or student');
      if (exam.passMarks && exam.passMarks.gt(exam.totalMarks)) {
        problems.push('pass marks are higher than the total marks');
      }
      if (problems.length) {
        throw new BadRequestException({
          code: EXAM_ERROR_CODES.NOT_READY_TO_PUBLISH,
          message: `Cannot publish yet: ${problems.join('; ')}`,
        });
      }
      await tx.exam.update({
        where: { id: examId },
        data: { status: ExamStatus.PUBLISHED, publishedAt: new Date() },
      });
    });
    return this.get(organizationId, examId);
  }

  /** Back to draft for editing — only while nobody has started. */
  async unpublish(organizationId: string, examId: string) {
    await this.prisma.$transaction(async (tx) => {
      const exam = await this.lockExam(tx, organizationId, examId);
      this.assertTransition(exam.status, ExamStatus.DRAFT);
      const attempts = await tx.examAttempt.count({ where: { organizationId, examId } });
      if (attempts > 0) {
        throw new ConflictException({
          code: EXAM_ERROR_CODES.HAS_ATTEMPTS,
          message: 'Students have already started this exam, so it can no longer be edited',
        });
      }
      await tx.exam.update({ where: { id: examId }, data: { status: ExamStatus.DRAFT, publishedAt: null } });
    });
    return this.get(organizationId, examId);
  }

  /** Cancelling a live exam ends every attempt still in progress. */
  async cancel(organizationId: string, examId: string, actor: AuthenticatedUser) {
    await this.prisma.$transaction(async (tx) => {
      const exam = await this.lockExam(tx, organizationId, examId);
      this.assertTransition(exam.status, ExamStatus.CANCELLED);
      if (exam.status === ExamStatus.PUBLISHED && exam.endAt <= new Date()) {
        throw new ConflictException({
          code: EXAM_ERROR_CODES.INVALID_TRANSITION,
          message: 'This exam has already ended. Archive it instead.',
        });
      }
      const now = new Date();
      const running = await tx.examAttempt.findMany({
        where: { organizationId, examId, status: ExamAttemptStatus.IN_PROGRESS },
        select: { id: true },
      });
      for (const attempt of running) {
        await this.grading.finalize(tx, organizationId, attempt.id, {
          status: ExamAttemptStatus.TERMINATED,
          submittedAt: now,
          terminatedReason: 'Exam cancelled',
          terminatedByUserId: actor.userId,
        });
      }
      await tx.exam.update({ where: { id: examId }, data: { status: ExamStatus.CANCELLED, cancelledAt: now } });
    }, EXAM_CANCEL_TX_OPTIONS);
    return this.get(organizationId, examId);
  }

  async archive(organizationId: string, examId: string) {
    await this.prisma.$transaction(async (tx) => {
      const exam = await this.lockExam(tx, organizationId, examId);
      this.assertTransition(exam.status, ExamStatus.ARCHIVED);
      if (exam.status === ExamStatus.PUBLISHED && exam.endAt > new Date()) {
        throw new ConflictException({
          code: EXAM_ERROR_CODES.NOT_ENDED,
          message: 'Archive the exam after it ends',
        });
      }
      await tx.exam.update({ where: { id: examId }, data: { status: ExamStatus.ARCHIVED, archivedAt: new Date() } });
    });
    return this.get(organizationId, examId);
  }

  /** Lets students see scores. Only after the window closes, so nobody can leak answers mid-exam. */
  async releaseResults(organizationId: string, examId: string) {
    const exam = await this.prisma.exam.findFirst({ where: { id: examId, organizationId } });
    if (!exam) throw this.examNotFound();
    if (exam.status !== ExamStatus.PUBLISHED && exam.status !== ExamStatus.ARCHIVED) {
      throw new ConflictException({
        code: EXAM_ERROR_CODES.INVALID_TRANSITION,
        message: 'Only published exams have results to release',
      });
    }
    if (exam.endAt > new Date()) {
      throw new ConflictException({ code: EXAM_ERROR_CODES.NOT_ENDED, message: 'Release results after the exam ends' });
    }
    await this.grading.finalizeExpired(organizationId, { examId });
    await this.prisma.exam.update({
      where: { id: examId },
      data: { resultsPublishedAt: exam.resultsPublishedAt ?? new Date() },
    });
    return this.get(organizationId, examId);
  }

  private questionData(dto: UpsertExamQuestionDto) {
    return {
      type: dto.type,
      text: dto.text,
      marks: dto.marks,
      negativeMarks: dto.negativeMarks ?? 0,
      explanation: dto.explanation?.trim() || null,
    };
  }

  private optionData(organizationId: string, dto: UpsertExamQuestionDto) {
    return dto.options.map((option, index) => ({
      organizationId,
      position: index + 1,
      text: option.text,
      isCorrect: option.isCorrect,
    }));
  }

  private assertQuestion(dto: UpsertExamQuestionDto): void {
    const problem = validateQuestionOptions(dto.type, dto.options);
    if (problem) {
      throw new BadRequestException({ code: EXAM_ERROR_CODES.INVALID_QUESTION, message: problem });
    }
    if ((dto.negativeMarks ?? 0) > dto.marks) {
      throw new BadRequestException({
        code: EXAM_ERROR_CODES.INVALID_QUESTION,
        message: 'Negative marks cannot exceed the marks for the question',
      });
    }
    if (dto.type === ExamQuestionType.TRUE_FALSE && dto.options.length !== 2) {
      throw new BadRequestException({
        code: EXAM_ERROR_CODES.INVALID_QUESTION,
        message: 'A true/false question has exactly two options',
      });
    }
  }

  private async recomputeTotalMarks(tx: Prisma.TransactionClient, organizationId: string, examId: string) {
    const sum = await tx.examQuestion.aggregate({ where: { organizationId, examId }, _sum: { marks: true } });
    await tx.exam.update({ where: { id: examId }, data: { totalMarks: sum._sum.marks ?? 0 } });
  }

  private async findQuestion(tx: Prisma.TransactionClient, organizationId: string, examId: string, questionId: string) {
    const question = await tx.examQuestion.findFirst({ where: { id: questionId, organizationId, examId } });
    if (!question) {
      throw new NotFoundException({ code: EXAM_ERROR_CODES.QUESTION_NOT_FOUND, message: 'Question not found' });
    }
    return question;
  }

  private assertSchedule(startAt: Date, endAt: Date, durationMinutes: number): void {
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || endAt <= startAt) {
      throw new BadRequestException({
        code: EXAM_ERROR_CODES.INVALID_SCHEDULE,
        message: 'The exam must end after it starts',
      });
    }
    if (durationMinutes * 60_000 > endAt.getTime() - startAt.getTime()) {
      throw new BadRequestException({
        code: EXAM_ERROR_CODES.INVALID_SCHEDULE,
        message: 'The duration is longer than the time between start and end',
      });
    }
  }

  private assertDraft(exam: Exam): void {
    if (exam.status !== ExamStatus.DRAFT) {
      throw new ConflictException({
        code: EXAM_ERROR_CODES.NOT_EDITABLE,
        message: 'Only draft exams can be edited. Move the exam back to draft first.',
      });
    }
  }

  private assertTransition(current: ExamStatus, next: ExamStatus): void {
    const allowed: Record<ExamStatus, ExamStatus[]> = {
      DRAFT: [ExamStatus.PUBLISHED, ExamStatus.CANCELLED],
      PUBLISHED: [ExamStatus.DRAFT, ExamStatus.CANCELLED, ExamStatus.ARCHIVED],
      CANCELLED: [ExamStatus.ARCHIVED],
      ARCHIVED: [],
    };
    if (!allowed[current].includes(next)) {
      throw new ConflictException({
        code: EXAM_ERROR_CODES.INVALID_TRANSITION,
        message: `Cannot move an exam from ${current.toLowerCase()} to ${next.toLowerCase()}`,
      });
    }
  }

  private async lockExam(tx: Prisma.TransactionClient, organizationId: string, examId: string): Promise<Exam> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Exam"
      WHERE id = ${examId}::uuid AND "organizationId" = ${organizationId}::uuid
      FOR UPDATE
    `;
    if (rows.length === 0) throw this.examNotFound();
    return tx.exam.findFirstOrThrow({ where: { id: examId, organizationId } });
  }

  private examNotFound(): NotFoundException {
    return new NotFoundException({ code: EXAM_ERROR_CODES.EXAM_NOT_FOUND, message: 'Exam not found' });
  }
}
