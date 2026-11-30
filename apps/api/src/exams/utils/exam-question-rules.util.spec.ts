import { ExamQuestionType } from '@prisma/client';
import { isSingleAnswerType, validateQuestionOptions } from './exam-question-rules.util';

const option = (text: string, isCorrect = false) => ({ text, isCorrect });

describe('validateQuestionOptions', () => {
  it('accepts a single-choice question with exactly one correct option', () => {
    expect(validateQuestionOptions(ExamQuestionType.SINGLE_CHOICE, [option('A', true), option('B')])).toBeNull();
  });

  it('rejects single choice with zero or two correct options', () => {
    expect(validateQuestionOptions(ExamQuestionType.SINGLE_CHOICE, [option('A'), option('B')])).toMatch(/exactly one/);
    expect(validateQuestionOptions(ExamQuestionType.SINGLE_CHOICE, [option('A', true), option('B', true)])).toMatch(/exactly one/);
  });

  it('requires at least one correct option for multiple choice', () => {
    expect(validateQuestionOptions(ExamQuestionType.MULTIPLE_CHOICE, [option('A'), option('B')])).toMatch(/at least one/);
    expect(validateQuestionOptions(ExamQuestionType.MULTIPLE_CHOICE, [option('A', true), option('B', true)])).toBeNull();
  });

  it('requires exactly two options for true/false', () => {
    expect(validateQuestionOptions(ExamQuestionType.TRUE_FALSE, [option('True', true), option('False'), option('Maybe')])).toMatch(/exactly two/);
  });

  it('rejects blank and duplicate options', () => {
    expect(validateQuestionOptions(ExamQuestionType.SINGLE_CHOICE, [option(' ', true), option('B')])).toMatch(/empty/);
    expect(validateQuestionOptions(ExamQuestionType.SINGLE_CHOICE, [option('Yes', true), option('yes ')])).toMatch(/different/);
  });

  it('treats only multiple choice as multi-answer', () => {
    expect(isSingleAnswerType(ExamQuestionType.MULTIPLE_CHOICE)).toBe(false);
    expect(isSingleAnswerType(ExamQuestionType.TRUE_FALSE)).toBe(true);
  });
});
