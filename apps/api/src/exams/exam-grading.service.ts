import { Injectable, Logger } from '@nestjs/common';
import { ExamAttemptStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EXAM_DEADLINE_GRACE_MS, EXAM_FINALIZE_TX_OPTIONS } from './constants/exam.constants';
import { gradeAttempt } from './utils/exam-grading.util';

type FinalStatus = Exclude<ExamAttemptStatus, 'IN_PROGRESS'>;

interface FinalizeOptions {
  status: FinalStatus;
  submittedAt: Date;
  terminatedReason?: string;
  terminatedByUserId?: string;
}

/**
 * Closes attempts and scores them. Finalization is guarded by `status = IN_PROGRESS`, so a
 * submit racing an auto-submit or a proctor termination grades the attempt exactly once.
 */
@Injectable()
export class ExamGradingService {
  private readonly logger = new Logger(ExamGradingService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Returns false when the attempt was already closed by someone else. */
  async finalize(
    tx: Prisma.TransactionClient,
    organizationId: string,
    attemptId: string,
    options: FinalizeOptions,
  ): Promise<boolean> {
    const claimed = await tx.examAttempt.updateMany({
      where: { id: attemptId, organizationId, status: ExamAttemptStatus.IN_PROGRESS },
      data: {
        status: options.status,
        submittedAt: options.submittedAt,
        terminatedReason: options.terminatedReason ?? null,
        terminatedByUserId: options.terminatedByUserId ?? null,
      },
    });
    if (claimed.count === 0) return false;

    const attempt = await tx.examAttempt.findFirstOrThrow({
      where: { id: attemptId, organizationId },
      select: {
        examId: true,
        answers: { select: { id: true, questionId: true, selectedOptionIds: true } },
      },
    });
    const questions = await tx.examQuestion.findMany({
      where: { organizationId, examId: attempt.examId },
      select: {
        id: true,
        type: true,
        marks: true,
        negativeMarks: true,
        options: { where: { isCorrect: true }, select: { id: true } },
      },
    });

    const result = gradeAttempt(
      questions.map((question) => ({
        id: question.id,
        type: question.type,
        marks: question.marks.toNumber(),
        negativeMarks: question.negativeMarks.toNumber(),
        correctOptionIds: question.options.map((option) => option.id),
      })),
      new Map(attempt.answers.map((answer) => [answer.questionId, answer.selectedOptionIds])),
    );

    // One updateMany per distinct (isCorrect, marks) pair keeps the round trips constant, so a
    // long paper cannot push the transaction past its timeout.
    const groups = new Map<string, { isCorrect: boolean; marksAwarded: number; questionIds: string[] }>();
    for (const graded of result.answers) {
      const key = `${graded.isCorrect}:${graded.marksAwarded}`;
      const group = groups.get(key) ?? { isCorrect: graded.isCorrect, marksAwarded: graded.marksAwarded, questionIds: [] };
      group.questionIds.push(graded.questionId);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      await tx.examAnswer.updateMany({
        where: { organizationId, attemptId, questionId: { in: group.questionIds } },
        data: { isCorrect: group.isCorrect, marksAwarded: group.marksAwarded },
      });
    }

    await tx.examAttempt.update({
      where: { id: attemptId },
      data: { score: result.score, correctCount: result.correctCount },
    });
    return true;
  }

  /**
   * Auto-submits attempts whose deadline (plus grace) has passed. Called lazily from reads, so
   * no background job is needed: a student who closes the browser is graded the next time
   * anyone looks at the exam.
   */
  async finalizeExpired(organizationId: string, where: { examId?: string; studentId?: string } = {}): Promise<void> {
    const cutoff = new Date(Date.now() - EXAM_DEADLINE_GRACE_MS);
    const expired = await this.prisma.examAttempt.findMany({
      where: {
        organizationId,
        status: ExamAttemptStatus.IN_PROGRESS,
        deadlineAt: { lt: cutoff },
        ...(where.examId ? { examId: where.examId } : {}),
        ...(where.studentId ? { studentId: where.studentId } : {}),
      },
      select: { id: true, deadlineAt: true },
      take: 500,
    });

    for (const attempt of expired) {
      try {
        await this.prisma.$transaction((tx) =>
          this.finalize(tx, organizationId, attempt.id, {
            status: ExamAttemptStatus.AUTO_SUBMITTED,
            submittedAt: attempt.deadlineAt,
          }),
          EXAM_FINALIZE_TX_OPTIONS,
        );
      } catch (error) {
        this.logger.warn(
          JSON.stringify({
            action: 'exam.attempt.auto_submit_failed',
            attemptId: attempt.id,
            error: error instanceof Error ? error.message : 'unknown_error',
          }),
        );
      }
    }
  }
}
