import { ExamQuestionType } from '@prisma/client';

export interface GradableQuestion {
  id: string;
  type: ExamQuestionType;
  marks: number;
  negativeMarks: number;
  correctOptionIds: string[];
}

export interface GradedAnswer {
  questionId: string;
  isCorrect: boolean;
  marksAwarded: number;
}

export interface GradeResult {
  score: number;
  correctCount: number;
  answers: GradedAnswer[];
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

/**
 * Objective grading. A question is correct only when the selected set equals the correct set
 * (multiple choice is all-or-nothing). Wrong answers cost `negativeMarks`; unanswered questions
 * score zero and are not returned in `answers`.
 */
export function gradeAttempt(
  questions: GradableQuestion[],
  selections: Map<string, string[]>,
): GradeResult {
  let score = 0;
  let correctCount = 0;
  const answers: GradedAnswer[] = [];

  for (const question of questions) {
    const selected = selections.get(question.id);
    if (!selected || selected.length === 0) continue;

    const correct = new Set(question.correctOptionIds);
    const chosen = new Set(selected);
    const isCorrect = chosen.size === correct.size && [...chosen].every((id) => correct.has(id));
    const marksAwarded = isCorrect ? question.marks : -question.negativeMarks;
    if (isCorrect) correctCount += 1;
    score += marksAwarded;
    answers.push({ questionId: question.id, isCorrect, marksAwarded: round2(marksAwarded) });
  }

  return { score: round2(score), correctCount, answers };
}
