import { ExamQuestionType } from '@prisma/client';

export interface QuestionOptionInput {
  text: string;
  isCorrect: boolean;
}

/** Returns a human-readable problem with a question's options, or null when they are valid. */
export function validateQuestionOptions(
  type: ExamQuestionType,
  options: QuestionOptionInput[],
): string | null {
  const texts = options.map((option) => option.text.trim());
  if (texts.some((text) => text.length === 0)) return 'Options cannot be empty';
  if (new Set(texts.map((text) => text.toLowerCase())).size !== texts.length) {
    return 'Options must be different from each other';
  }
  const correctCount = options.filter((option) => option.isCorrect).length;

  switch (type) {
    case ExamQuestionType.TRUE_FALSE:
      if (options.length !== 2) return 'A true/false question has exactly two options';
      if (correctCount !== 1) return 'Mark exactly one option as correct';
      return null;
    case ExamQuestionType.SINGLE_CHOICE:
      if (options.length < 2) return 'Add at least two options';
      if (correctCount !== 1) return 'Mark exactly one option as correct';
      return null;
    case ExamQuestionType.MULTIPLE_CHOICE:
      if (options.length < 2) return 'Add at least two options';
      if (correctCount < 1) return 'Mark at least one option as correct';
      return null;
    default:
      return 'Unsupported question type';
  }
}

/** Single-answer question types accept at most one selected option. */
export function isSingleAnswerType(type: ExamQuestionType): boolean {
  return type !== ExamQuestionType.MULTIPLE_CHOICE;
}
