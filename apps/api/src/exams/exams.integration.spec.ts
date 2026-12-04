import { ExamAttemptStatus, ExamProctorEventType, ExamQuestionType, ExamReviewOutcome, PrismaClient } from '@prisma/client';
import { AuthenticatedUser } from '../auth/types/authenticated-user.types';
import { PrismaService } from '../prisma/prisma.service';
import { StudentContextService } from '../student-self/student-context.service';
import { ExamAttemptsService } from './exam-attempts.service';
import { ExamEligibilityService } from './exam-eligibility.service';
import { ExamGradingService } from './exam-grading.service';
import { ExamMonitoringService } from './exam-monitoring.service';
import { ExamsService } from './exams.service';

const describeIfDatabase = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeIfDatabase('Exams integration', () => {
  let prisma: PrismaClient;
  let exams: ExamsService;
  let attempts: ExamAttemptsService;
  let monitoring: ExamMonitoringService;
  const suffix = Date.now();
  const orgIds: string[] = [];
  let orgAId: string;
  let orgBId: string;
  let admin: AuthenticatedUser;
  let classId: string;
  let sectionAId: string;
  let sectionBId: string;
  let studentOrgBId: string;
  const students: Record<'inSection' | 'inOtherSection' | 'picked' | 'late' | 'outsider' | 'orgB', { id: string; user: AuthenticatedUser }> =
    {} as never;
  let examId: string;
  let questionIds: { single: string; multi: string; trueFalse: string };

  const actor = (userId: string, organizationId: string, email: string): AuthenticatedUser =>
    ({ userId, organizationId, email, sessionId: `exam-session-${userId}` }) as AuthenticatedUser;

  async function makeStudent(organizationId: string, key: string, sectionId: string | null) {
    const user = await prisma.user.create({ data: { organizationId, email: `exam-${key}-${suffix}@example.com` } });
    const student = await prisma.student.create({
      data: { organizationId, userId: user.id, sectionId, studentCode: `EX-${key}-${suffix}`, firstName: 'Exam', lastName: key },
    });
    return { id: student.id, user: actor(user.id, organizationId, user.email) };
  }

  const options = (correct: number[], texts: string[]) => texts.map((text, index) => ({ text, isCorrect: correct.includes(index) }));

  beforeAll(async () => {
    prisma = new PrismaClient();
    await prisma.$connect();
    const orgA = await prisma.organization.create({ data: { name: 'Exam School A', code: `exam-a-${suffix}` } });
    const orgB = await prisma.organization.create({ data: { name: 'Exam School B', code: `exam-b-${suffix}` } });
    orgAId = orgA.id;
    orgBId = orgB.id;
    orgIds.push(orgAId, orgBId);

    const adminUser = await prisma.user.create({ data: { organizationId: orgAId, email: `exam-admin-${suffix}@example.com` } });
    admin = actor(adminUser.id, orgAId, adminUser.email);

    const unit = await prisma.academicUnit.create({ data: { organizationId: orgAId, name: `Grade 9 ${suffix}` } });
    classId = unit.id;
    sectionAId = (await prisma.section.create({ data: { organizationId: orgAId, classId, name: 'A' } })).id;
    sectionBId = (await prisma.section.create({ data: { organizationId: orgAId, classId, name: 'B' } })).id;

    students.inSection = await makeStudent(orgAId, 'in-section', sectionAId);
    students.inOtherSection = await makeStudent(orgAId, 'other-section', sectionBId);
    students.picked = await makeStudent(orgAId, 'picked', null);
    students.late = await makeStudent(orgAId, 'late', sectionAId);
    students.outsider = await makeStudent(orgAId, 'outsider', null);
    students.orgB = await makeStudent(orgBId, 'org-b', null);
    studentOrgBId = students.orgB.id;

    const service = prisma as unknown as PrismaService;
    const eligibility = new ExamEligibilityService();
    const grading = new ExamGradingService(service);
    exams = new ExamsService(service, eligibility, grading);
    attempts = new ExamAttemptsService(service, new StudentContextService(service), eligibility, grading);
    monitoring = new ExamMonitoringService(service, eligibility, grading);
  });

  afterAll(async () => {
    const where = { organizationId: { in: orgIds } };
    await prisma.examProctorEvent.deleteMany({ where });
    await prisma.examAnswer.deleteMany({ where });
    await prisma.examAttempt.deleteMany({ where });
    await prisma.exam.deleteMany({ where });
    await prisma.student.deleteMany({ where });
    await prisma.section.deleteMany({ where });
    await prisma.academicUnit.deleteMany({ where });
    await prisma.user.deleteMany({ where });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    await prisma.$disconnect();
  });

  it('builds a draft exam and refuses to publish it until it is complete', async () => {
    const now = Date.now();
    const exam = await exams.create(orgAId, admin, {
      title: 'Physics unit test',
      startAt: new Date(now - 60_000).toISOString(),
      endAt: new Date(now + 3_600_000).toISOString(),
      durationMinutes: 30,
      violationLimit: 3,
    });
    examId = exam.id;
    expect(exam).toMatchObject({ status: 'DRAFT', phase: 'DRAFT', totalMarks: 0 });

    await expect(exams.publish(orgAId, examId)).rejects.toMatchObject({ response: { code: 'EXAM_NOT_READY_TO_PUBLISH' } });
    await expect(
      exams.create(orgAId, admin, {
        title: 'Too long',
        startAt: new Date(now).toISOString(),
        endAt: new Date(now + 10 * 60_000).toISOString(),
        durationMinutes: 30,
      }),
    ).rejects.toMatchObject({ response: { code: 'EXAM_INVALID_SCHEDULE' } });

    await expect(
      exams.addQuestion(orgAId, examId, { type: ExamQuestionType.SINGLE_CHOICE, text: 'Bad', marks: 1, options: options([0, 1], ['A', 'B']) }),
    ).rejects.toMatchObject({ response: { code: 'EXAM_INVALID_QUESTION' } });

    await exams.addQuestion(orgAId, examId, {
      type: ExamQuestionType.SINGLE_CHOICE, text: 'g on Earth?', marks: 2, negativeMarks: 0.5, options: options([1], ['1.6', '9.8', '24']),
    });
    await exams.addQuestion(orgAId, examId, {
      type: ExamQuestionType.MULTIPLE_CHOICE, text: 'Vector quantities?', marks: 3, options: options([0, 2], ['Velocity', 'Mass', 'Force']),
    });
    const withQuestions = await exams.addQuestion(orgAId, examId, {
      type: ExamQuestionType.TRUE_FALSE, text: 'Light is faster than sound', marks: 1, options: options([0], ['True', 'False']),
    });
    expect(withQuestions.totalMarks).toBe(6);
    const [single, multi, trueFalse] = withQuestions.questions.map((question) => question.id);
    questionIds = { single, multi, trueFalse };
  });

  it('assigns the exam to a section and a picked student, rejecting other tenants', async () => {
    await expect(
      exams.setTargets(orgAId, examId, { classIds: [], sectionIds: [], studentIds: [studentOrgBId] }),
    ).rejects.toMatchObject({ response: { code: 'EXAM_INVALID_TARGET' } });

    const byClass = await exams.setTargets(orgAId, examId, { classIds: [classId], sectionIds: [], studentIds: [] });
    expect(byClass.eligibleStudentCount).toBe(3); // in-section, other-section, late

    const targeted = await exams.setTargets(orgAId, examId, {
      classIds: [],
      sectionIds: [sectionAId],
      studentIds: [students.picked.id],
    });
    expect(targeted.eligibleStudentCount).toBe(3); // in-section, late, picked
    const published = await exams.publish(orgAId, examId);
    expect(published).toMatchObject({ status: 'PUBLISHED', phase: 'LIVE' });
    await expect(exams.addQuestion(orgAId, examId, {
      type: ExamQuestionType.TRUE_FALSE, text: 'Late edit', marks: 1, options: options([0], ['True', 'False']),
    })).rejects.toMatchObject({ response: { code: 'EXAM_NOT_EDITABLE' } });
  });

  it('isolates exams by tenant and by assignment', async () => {
    await expect(exams.get(orgBId, examId)).rejects.toMatchObject({ response: { code: 'EXAM_NOT_FOUND' } });
    await expect(monitoring.roster(orgBId, examId, { page: 1, pageSize: 100, sort: 'violations' })).rejects.toMatchObject({
      response: { code: 'EXAM_NOT_FOUND' },
    });
    await expect(attempts.start(students.orgB.user, examId, {}, {})).rejects.toMatchObject({ response: { code: 'EXAM_NOT_FOUND' } });

    expect((await attempts.listForStudent(students.outsider.user)).data).toHaveLength(0);
    await expect(attempts.start(students.outsider.user, examId, {}, {})).rejects.toMatchObject({ response: { code: 'EXAM_NOT_FOUND' } });
    expect((await attempts.listForStudent(students.inSection.user)).data.map((exam) => exam.id)).toEqual([examId]);
  });

  it('serves a paper without answers, saves answers, and grades on submit', async () => {
    const { data: paper } = await attempts.start(students.inSection.user, examId, {}, { ipAddress: '10.0.0.5' });
    expect(paper.questions).toHaveLength(3);
    expect(JSON.stringify(paper.questions)).not.toContain('isCorrect');
    const optionId = (questionId: string, text: string) =>
      paper.questions.find((question) => question.id === questionId)!.options.find((option) => option.text === text)!.id;

    await expect(
      attempts.saveAnswer(students.inSection.user, paper.attempt.id, questionIds.single, {
        sessionToken: paper.sessionToken,
        selectedOptionIds: [optionId(questionIds.single, '1.6'), optionId(questionIds.single, '9.8')],
      }),
    ).rejects.toMatchObject({ response: { code: 'EXAM_INVALID_ANSWER' } });

    await attempts.saveAnswer(students.inSection.user, paper.attempt.id, questionIds.single, {
      sessionToken: paper.sessionToken,
      selectedOptionIds: [optionId(questionIds.single, '9.8')],
    });
    const saved = await attempts.saveAnswer(students.inSection.user, paper.attempt.id, questionIds.multi, {
      sessionToken: paper.sessionToken,
      selectedOptionIds: [optionId(questionIds.multi, 'Velocity')],
    });
    expect(saved.data.answeredCount).toBe(2);

    // Reloading the same tab with its token resumes without a violation.
    const resumed = await attempts.start(students.inSection.user, examId, { resumeToken: paper.sessionToken }, {});
    expect(resumed.data.attempt.violationCount).toBe(0);
    expect(resumed.data.answers[questionIds.single]).toEqual([optionId(questionIds.single, '9.8')]);

    const submitted = await attempts.submit(students.inSection.user, paper.attempt.id, { sessionToken: paper.sessionToken });
    expect(submitted.data.status).toBe(ExamAttemptStatus.SUBMITTED);
    const graded = await prisma.examAttempt.findUniqueOrThrow({ where: { id: paper.attempt.id } });
    expect(graded.score?.toNumber()).toBe(2); // 2 (correct single) + 0 (partial multi, no negative)
    expect(graded.correctCount).toBe(1);

    await expect(
      attempts.saveAnswer(students.inSection.user, paper.attempt.id, questionIds.trueFalse, {
        sessionToken: paper.sessionToken,
        selectedOptionIds: [],
      }),
    ).rejects.toMatchObject({ response: { code: 'EXAM_ATTEMPT_CLOSED' } });
    await expect(attempts.start(students.inSection.user, examId, {}, {})).rejects.toMatchObject({ response: { code: 'EXAM_ATTEMPT_CLOSED' } });
  });

  it('locks out the old tab when the exam is opened elsewhere and ends the attempt at the violation limit', async () => {
    const first = await attempts.start(students.picked.user, examId, {}, {});
    const second = await attempts.start(students.picked.user, examId, {}, { userAgent: 'other-device' });
    expect(second.data.attempt.violationCount).toBe(1);

    await expect(
      attempts.heartbeat(students.picked.user, first.data.attempt.id, { sessionToken: first.data.sessionToken }),
    ).rejects.toMatchObject({ response: { code: 'EXAM_SESSION_REPLACED' } });

    const info = await attempts.reportEvents(students.picked.user, second.data.attempt.id, {
      sessionToken: second.data.sessionToken,
      events: [{ type: ExamProctorEventType.CONTEXT_MENU, occurredAt: new Date().toISOString() }],
    });
    expect(info.data).toMatchObject({ status: ExamAttemptStatus.IN_PROGRESS, violationCount: 1 });

    const ended = await attempts.reportEvents(students.picked.user, second.data.attempt.id, {
      sessionToken: second.data.sessionToken,
      events: [
        { type: ExamProctorEventType.TAB_HIDDEN, occurredAt: new Date().toISOString(), details: { durationMs: 4000, nested: { no: 1 } } },
        { type: ExamProctorEventType.FULLSCREEN_EXIT, occurredAt: '2000-01-01T00:00:00.000Z' },
      ],
    });
    expect(ended.data).toMatchObject({ status: ExamAttemptStatus.TERMINATED, violationCount: 3 });

    const detail = await monitoring.attemptDetail(orgAId, examId, second.data.attempt.id);
    expect(detail.data.eventCounts).toMatchObject({ SESSION_REPLACED: 1, CONTEXT_MENU: 1, TAB_HIDDEN: 1, FULLSCREEN_EXIT: 1 });
    const tabHidden = detail.data.events.find((event) => event.type === 'TAB_HIDDEN');
    expect(tabHidden?.details).toEqual({ durationMs: 4000 });
    const exitEvent = detail.data.events.find((event) => event.type === 'FULLSCREEN_EXIT')!;
    expect(new Date(exitEvent.occurredAt).getTime()).toBeGreaterThanOrEqual(new Date(detail.data.startedAt).getTime());
  });

  it('auto-submits expired attempts, shows them on the roster, and records reviews', async () => {
    const { data: paper } = await attempts.start(students.late.user, examId, {}, {});
    await prisma.examAttempt.update({ where: { id: paper.attempt.id }, data: { deadlineAt: new Date(Date.now() - 60_000) } });

    const roster = await monitoring.roster(orgAId, examId, { page: 1, pageSize: 100, sort: 'violations' });
    expect(roster.summary).toMatchObject({ assigned: 3, notStarted: 0, inProgress: 0, finished: 2, terminated: 1, flagged: 1 });
    expect(roster.data[0]).toMatchObject({ studentId: students.picked.id, violationCount: 3, state: 'TERMINATED' });
    expect(roster.data.find((row) => row.studentId === students.late.id)?.state).toBe(ExamAttemptStatus.AUTO_SUBMITTED);
    expect(roster.recentViolations.length).toBeGreaterThan(0);

    const flagged = await monitoring.roster(orgAId, examId, { page: 1, pageSize: 100, sort: 'name', filter: 'FLAGGED' });
    expect(flagged.data.map((row) => row.studentId)).toEqual([students.picked.id]);

    const picked = roster.data[0];
    const reviewed = await monitoring.review(orgAId, examId, picked.attemptId!, admin, {
      outcome: ExamReviewOutcome.MISCONDUCT,
      note: 'Switched tabs repeatedly',
    });
    expect(reviewed.data).toMatchObject({ reviewOutcome: 'MISCONDUCT', reviewedBy: admin.email });
    await expect(monitoring.review(orgBId, examId, picked.attemptId!, admin, { outcome: ExamReviewOutcome.CLEARED })).rejects.toMatchObject({
      response: { code: 'EXAM_ATTEMPT_NOT_FOUND' },
    });
  });

  it('releases results only after the exam ends and withholds misconduct scores', async () => {
    await expect(attempts.getResult(students.inSection.user, examId)).rejects.toMatchObject({
      response: { code: 'EXAM_RESULTS_NOT_RELEASED' },
    });
    await expect(exams.releaseResults(orgAId, examId)).rejects.toMatchObject({ response: { code: 'EXAM_NOT_ENDED' } });
    await expect(exams.unpublish(orgAId, examId)).rejects.toMatchObject({ response: { code: 'EXAM_HAS_ATTEMPTS' } });

    await prisma.exam.update({ where: { id: examId }, data: { endAt: new Date(Date.now() - 1000) } });
    const released = await exams.releaseResults(orgAId, examId);
    expect(released.resultsPublishedAt).not.toBeNull();

    const result = await attempts.getResult(students.inSection.user, examId);
    expect(result.data).toMatchObject({ attempted: true, withheld: false, score: 2, totalMarks: 6, correctCount: 1 });
    const withheld = await attempts.getResult(students.picked.user, examId);
    expect(withheld.data).toMatchObject({ attempted: true, withheld: true });

    const archived = await exams.archive(orgAId, examId);
    expect(archived.status).toBe('ARCHIVED');
  });

  it('cancelling a live exam ends attempts in progress', async () => {
    const now = Date.now();
    const exam = await exams.create(orgAId, admin, {
      title: 'Chemistry quiz',
      startAt: new Date(now - 60_000).toISOString(),
      endAt: new Date(now + 3_600_000).toISOString(),
      durationMinutes: 20,
    });
    await exams.addQuestion(orgAId, exam.id, {
      type: ExamQuestionType.TRUE_FALSE, text: 'Water boils at 100°C at sea level', marks: 1, options: options([0], ['True', 'False']),
    });
    await exams.setTargets(orgAId, exam.id, { classIds: [], sectionIds: [], studentIds: [students.outsider.id] });
    await exams.publish(orgAId, exam.id);
    const { data: paper } = await attempts.start(students.outsider.user, exam.id, {}, {});

    await exams.cancel(orgAId, exam.id, admin);
    const attempt = await prisma.examAttempt.findUniqueOrThrow({ where: { id: paper.attempt.id } });
    expect(attempt).toMatchObject({ status: ExamAttemptStatus.TERMINATED, terminatedReason: 'Exam cancelled' });
  });

  it('grades a long paper on manual submit, even with an answer save racing the submit', async () => {
    const now = Date.now();
    const student = await makeStudent(orgAId, 'long-paper', null);
    const exam = await exams.create(orgAId, admin, {
      title: 'Long quiz',
      startAt: new Date(now - 60_000).toISOString(),
      endAt: new Date(now + 3_600_000).toISOString(),
      durationMinutes: 30,
    });
    const questionCount = 40;
    for (let index = 0; index < questionCount; index += 1) {
      await exams.addQuestion(orgAId, exam.id, {
        type: ExamQuestionType.SINGLE_CHOICE, text: `Q${index}`, marks: 2, negativeMarks: 0.5, options: options([0], ['Right', 'Wrong']),
      });
    }
    await exams.setTargets(orgAId, exam.id, { classIds: [], sectionIds: [], studentIds: [student.id] });
    await exams.publish(orgAId, exam.id);

    const { data: paper } = await attempts.start(student.user, exam.id, {}, {});
    const pick = (questionId: string, text: string) =>
      paper.questions.find((question) => question.id === questionId)!.options.find((option) => option.text === text)!.id;
    const [lastQuestion, ...others] = paper.questions.map((question) => question.id);
    // 30 right, 9 wrong; the last question is saved concurrently with the submit.
    for (const [index, questionId] of others.entries()) {
      await attempts.saveAnswer(student.user, paper.attempt.id, questionId, {
        sessionToken: paper.sessionToken,
        selectedOptionIds: [pick(questionId, index < 30 ? 'Right' : 'Wrong')],
      });
    }

    const [save, submit] = await Promise.allSettled([
      attempts.saveAnswer(student.user, paper.attempt.id, lastQuestion, {
        sessionToken: paper.sessionToken,
        selectedOptionIds: [pick(lastQuestion, 'Right')],
      }),
      attempts.submit(student.user, paper.attempt.id, { sessionToken: paper.sessionToken }),
    ]);
    expect(submit).toMatchObject({ status: 'fulfilled', value: { data: { status: ExamAttemptStatus.SUBMITTED } } });
    // The racing save either landed before the submit or was refused as closed, never a raw DB error.
    const lastSaved = save.status === 'fulfilled';
    if (!lastSaved) expect(save.reason).toMatchObject({ response: { code: 'EXAM_ATTEMPT_CLOSED' } });

    const graded = await prisma.examAttempt.findUniqueOrThrow({ where: { id: paper.attempt.id }, include: { answers: true } });
    const correct = 30 + (lastSaved ? 1 : 0);
    expect(graded.correctCount).toBe(correct);
    expect(graded.score?.toNumber()).toBe(correct * 2 - 9 * 0.5);
    expect(graded.answers).toHaveLength(lastSaved ? questionCount : questionCount - 1);
    for (const answer of graded.answers) {
      expect(answer.isCorrect).not.toBeNull();
      expect(answer.marksAwarded?.toNumber()).toBe(answer.isCorrect ? 2 : -0.5);
    }
  });
});
