import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { REQUIRE_PERMISSIONS_KEY } from '../common/constants/rbac.constants';
import { ReportProctorEventsDto } from './dto/exam-attempt.dto';
import { CreateExamDto, UpsertExamQuestionDto } from './dto/exam.dto';
import { ExamsController } from './exams.controller';
import { StudentExamsController } from './student-exams.controller';

const permissionsOf = (handler: unknown) => Reflect.getMetadata(REQUIRE_PERMISSIONS_KEY, handler as object);
const strict = { whitelist: true, forbidNonWhitelisted: true };

describe('Exam controller contracts', () => {
  it('splits staff permissions between authoring, publishing and monitoring', () => {
    const staff = ExamsController.prototype;
    expect(permissionsOf(staff.list)).toEqual(['exam.view']);
    expect(permissionsOf(staff.get)).toEqual(['exam.view']);
    for (const handler of [staff.create, staff.update, staff.remove, staff.addQuestion, staff.updateQuestion, staff.deleteQuestion, staff.setTargets]) {
      expect(permissionsOf(handler)).toEqual(['exam.manage']);
    }
    for (const handler of [staff.publish, staff.unpublish, staff.cancel, staff.archive, staff.releaseResults]) {
      expect(permissionsOf(handler)).toEqual(['exam.publish']);
    }
    for (const handler of [staff.roster, staff.attempt, staff.terminate, staff.review]) {
      expect(permissionsOf(handler)).toEqual(['exam.monitor']);
    }
  });

  it('gates every student endpoint on the self-service exam permission', () => {
    const student = StudentExamsController.prototype;
    for (const handler of [student.list, student.get, student.start, student.result, student.saveAnswer, student.heartbeat, student.reportEvents, student.submit]) {
      expect(permissionsOf(handler)).toEqual(['student.self.exam.take']);
    }
  });

  it('rejects lifecycle fields on the exam DTO', async () => {
    const errors = await validate(
      plainToInstance(CreateExamDto, {
        title: 'Quiz',
        startAt: '2027-01-01T10:00:00.000Z',
        endAt: '2027-01-01T11:00:00.000Z',
        durationMinutes: 30,
        status: 'PUBLISHED',
        resultsPublishedAt: '2027-01-01T12:00:00.000Z',
      }),
      strict,
    );
    expect(errors.map((error) => error.property)).toEqual(expect.arrayContaining(['status', 'resultsPublishedAt']));
  });

  it('validates nested question options', async () => {
    const errors = await validate(
      plainToInstance(UpsertExamQuestionDto, { type: 'SINGLE_CHOICE', text: 'Q', marks: 1, options: [{ text: '', isCorrect: 'yes' }] }),
      strict,
    );
    expect(errors.map((error) => error.property)).toContain('options');
  });

  it('refuses server-only proctor events from the browser', async () => {
    const errors = await validate(
      plainToInstance(ReportProctorEventsDto, {
        sessionToken: 'token',
        events: [{ type: 'SESSION_REPLACED', occurredAt: '2027-01-01T10:00:00.000Z' }],
      }),
      strict,
    );
    expect(errors.map((error) => error.property)).toContain('events');
  });
});
