import { ExamQuestionType } from '@prisma/client';
import { gradeAttempt, GradableQuestion } from './exam-grading.util';

const questions: GradableQuestion[] = [
  { id: 'q1', type: ExamQuestionType.SINGLE_CHOICE, marks: 2, negativeMarks: 0.5, correctOptionIds: ['a'] },
  { id: 'q2', type: ExamQuestionType.MULTIPLE_CHOICE, marks: 3, negativeMarks: 1, correctOptionIds: ['x', 'y'] },
  { id: 'q3', type: ExamQuestionType.TRUE_FALSE, marks: 1, negativeMarks: 0, correctOptionIds: ['t'] },
];

describe('gradeAttempt', () => {
  it('awards full marks only when the selected set equals the correct set', () => {
    const result = gradeAttempt(questions, new Map([['q1', ['a']], ['q2', ['y', 'x']], ['q3', ['t']]]));
    expect(result).toMatchObject({ score: 6, correctCount: 3 });
  });

  it('treats a partial multiple-choice selection as wrong and applies negative marks', () => {
    const result = gradeAttempt(questions, new Map([['q1', ['b']], ['q2', ['x']]]));
    expect(result.score).toBe(-1.5);
    expect(result.correctCount).toBe(0);
    expect(result.answers).toEqual([
      { questionId: 'q1', isCorrect: false, marksAwarded: -0.5 },
      { questionId: 'q2', isCorrect: false, marksAwarded: -1 },
    ]);
  });

  it('scores unanswered and empty selections as zero without penalty', () => {
    const result = gradeAttempt(questions, new Map([['q2', []]]));
    expect(result).toEqual({ score: 0, correctCount: 0, answers: [] });
  });

  it('rejects a multiple-choice answer that adds a wrong option to the correct ones', () => {
    const result = gradeAttempt(questions, new Map([['q2', ['x', 'y', 'z']]]));
    expect(result.answers[0]).toMatchObject({ isCorrect: false, marksAwarded: -1 });
  });
});
