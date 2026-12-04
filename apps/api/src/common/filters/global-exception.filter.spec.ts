import { ArgumentsHost, ConflictException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { GlobalExceptionFilter, isTransientTransactionError } from './global-exception.filter';

const prismaError = (code: string, meta?: Record<string, unknown>, message = 'db error') =>
  new Prisma.PrismaClientKnownRequestError(message, { code, clientVersion: 'test', meta });

function run(exception: unknown, isProduction = true) {
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({ method: 'POST', url: '/api/v1/student-self/exam-attempts/a/submit' }),
    }),
  } as unknown as ArgumentsHost;
  const config = { get: () => ({ isProduction }) } as unknown as ConfigService;
  new GlobalExceptionFilter(config).catch(exception, host);
  return { status: response.status.mock.calls[0][0] as number, body: response.json.mock.calls[0][0] };
}

describe('GlobalExceptionFilter', () => {
  beforeAll(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  it.each([
    ['P2024 pool timeout', prismaError('P2024')],
    ['P2028 transaction timeout', prismaError('P2028')],
    ['P2034 write conflict', prismaError('P2034')],
    ['P2010 deadlock', prismaError('P2010', { code: '40P01', message: 'deadlock detected' })],
    ['P2010 lock not available', prismaError('P2010', { code: '55P03' })],
    ['P2010 serialization (code only in message)', prismaError('P2010', undefined, 'Raw query failed. Code: `40001`')],
  ])('maps %s to a retryable 503', (_label, error) => {
    expect(isTransientTransactionError(error)).toBe(true);
    const { status, body } = run(error);
    expect(status).toBe(503);
    expect(body).toMatchObject({ code: 'TRANSIENT_DB_ERROR', message: expect.stringMatching(/try again/i) });
  });

  it('keeps other raw-query failures as a 500 with a hidden message in production', () => {
    const error = prismaError('P2010', { code: '42P01', message: 'relation does not exist' });
    expect(isTransientTransactionError(error)).toBe(false);
    const { status, body } = run(error);
    expect(status).toBe(500);
    expect(body).toMatchObject({ code: 'INTERNAL_SERVER_ERROR', message: 'Internal server error' });
  });

  it('passes HttpException code and message through', () => {
    const { status, body } = run(new ConflictException({ code: 'EXAM_ATTEMPT_CLOSED', message: 'Time is up.' }));
    expect(status).toBe(409);
    expect(body).toMatchObject({ code: 'EXAM_ATTEMPT_CLOSED', message: 'Time is up.' });
  });
});
