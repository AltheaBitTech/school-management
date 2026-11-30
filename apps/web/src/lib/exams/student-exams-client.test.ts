import { describe, expect, it } from 'vitest';
import { describeStudentExam, type StudentExam } from './student-exams-client';

const exam = (overrides: Partial<StudentExam>): StudentExam => ({
  id: 'e1', title: 'Quiz', subject: null, instructions: null, phase: 'LIVE',
  startAt: '2027-01-01T10:00:00.000Z', endAt: '2027-01-01T11:00:00.000Z', durationMinutes: 30,
  totalMarks: 10, passMarks: null, questionCount: 5, requireFullscreen: true, requireWebcam: false,
  violationLimit: null, canStart: true, resultAvailable: false, attempt: null, ...overrides,
});
const attempt = (status: NonNullable<StudentExam['attempt']>['status']) => ({
  id: 'a1', status, startedAt: '2027-01-01T10:00:00.000Z', deadlineAt: '2027-01-01T10:30:00.000Z', submittedAt: null, terminatedReason: null,
});

describe('describeStudentExam', () => {
  it('describes each stage of an exam for the student', () => {
    expect(describeStudentExam(exam({ phase: 'UPCOMING', canStart: false })).label).toBe('Upcoming');
    expect(describeStudentExam(exam({})).label).toBe('Open now');
    expect(describeStudentExam(exam({ attempt: attempt('IN_PROGRESS') })).label).toMatch(/resume/);
    expect(describeStudentExam(exam({ canStart: false, attempt: attempt('SUBMITTED') })).label).toMatch(/waiting for results/);
    expect(describeStudentExam(exam({ canStart: false, resultAvailable: true, attempt: attempt('SUBMITTED') })).label).toBe('Result available');
    expect(describeStudentExam(exam({ canStart: false, attempt: attempt('TERMINATED') })).label).toBe('Ended early');
    expect(describeStudentExam(exam({ phase: 'ENDED', canStart: false })).label).toBe('Missed');
  });
});
