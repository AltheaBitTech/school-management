import { tunePooledDatabaseUrl } from './prisma.service';

describe('tunePooledDatabaseUrl', () => {
  it('raises a connection limit of 1 and extends the pool timeout', () => {
    const tuned = tunePooledDatabaseUrl('postgresql://u:p@host:6543/db?pgbouncer=true&connection_limit=1');
    const params = new URL(tuned as string).searchParams;
    expect(params.get('connection_limit')).toBe('5');
    expect(params.get('pool_timeout')).toBe('20');
    expect(params.get('pgbouncer')).toBe('true');
  });

  it('keeps an explicitly larger connection limit', () => {
    const tuned = tunePooledDatabaseUrl('postgresql://u:p@host:5432/db?connection_limit=12&pool_timeout=30');
    const params = new URL(tuned as string).searchParams;
    expect(params.get('connection_limit')).toBe('12');
    expect(params.get('pool_timeout')).toBe('30');
  });

  it('leaves a URL without a limit unchanged apart from the timeout', () => {
    const tuned = tunePooledDatabaseUrl('postgresql://u:p@host:5432/db');
    const params = new URL(tuned as string).searchParams;
    expect(params.has('connection_limit')).toBe(false);
    expect(params.get('pool_timeout')).toBe('20');
  });
});
