import { describe, expect, it } from 'vitest';
import { validateExamSettings } from './ExamSettingsForm';
import { validateQuestionDraft } from './QuestionEditorDialog';

const base = {
  title: 'Physics test',
  subject: '',
  instructions: '',
  startAt: '2027-01-10T10:00',
  endAt: '2027-01-10T11:00',
  durationMinutes: '45',
  passMarks: '',
  shuffleQuestions: true,
  shuffleOptions: true,
  requireFullscreen: true,
  requireWebcam: false,
  violationLimit: '',
};

describe('validateExamSettings', () => {
  it('accepts a complete schedule', () => {
    expect(validateExamSettings(base)).toEqual({});
  });

  it('flags a missing title, reversed window, and a duration longer than the window', () => {
    expect(validateExamSettings({ ...base, title: ' ' }).title).toMatch(/required/);
    expect(validateExamSettings({ ...base, endAt: '2027-01-10T09:00' }).endAt).toMatch(/after the start/);
    expect(validateExamSettings({ ...base, durationMinutes: '90' }).durationMinutes).toMatch(/fit in the 60 minutes/);
    expect(validateExamSettings({ ...base, violationLimit: '0' }).violationLimit).toMatch(/1 to 100/);
  });
});

describe('validateQuestionDraft', () => {
  const question = {
    type: 'SINGLE_CHOICE' as const,
    text: 'Capital of France?',
    marks: 1,
    negativeMarks: 0,
    options: [
      { text: 'Paris', isCorrect: true },
      { text: 'Rome', isCorrect: false },
    ],
  };

  it('accepts a valid question', () => {
    expect(validateQuestionDraft(question)).toBeNull();
  });

  it('rejects empty or duplicate options and wrong correct-answer counts', () => {
    expect(validateQuestionDraft({ ...question, options: [{ text: 'Paris', isCorrect: true }, { text: '', isCorrect: false }] })).toMatch(/Fill in/);
    expect(validateQuestionDraft({ ...question, options: [{ text: 'Paris', isCorrect: true }, { text: 'paris', isCorrect: false }] })).toMatch(/different/);
    expect(validateQuestionDraft({ ...question, options: question.options.map((option) => ({ ...option, isCorrect: true })) })).toMatch(/exactly one/);
    expect(validateQuestionDraft({ ...question, type: 'MULTIPLE_CHOICE', options: question.options.map((option) => ({ ...option, isCorrect: false })) })).toMatch(/at least one/);
    expect(validateQuestionDraft({ ...question, negativeMarks: 2 })).toMatch(/cannot be more/);
  });
});
