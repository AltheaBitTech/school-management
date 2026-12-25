import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Serverless instances each hold their own pool, and dashboards fan out many
 * queries per request. A URL that pins `connection_limit=1` (a common Supabase
 * pooler snippet) makes those requests queue past `pool_timeout` and fail with
 * a transient error. Raise a too-small limit and give queued queries longer,
 * while leaving an explicitly larger setting untouched.
 */
export function tunePooledDatabaseUrl(url: string | undefined): string | undefined {
  if (!url) {
    return url;
  }
  try {
    const parsed = new URL(url);
    const limit = Number(parsed.searchParams.get('connection_limit') ?? '');
    if (parsed.searchParams.has('connection_limit') && Number.isFinite(limit) && limit < 5) {
      parsed.searchParams.set('connection_limit', '5');
    }
    const timeout = Number(parsed.searchParams.get('pool_timeout') ?? '');
    if (!parsed.searchParams.has('pool_timeout') || (Number.isFinite(timeout) && timeout < 20)) {
      parsed.searchParams.set('pool_timeout', '20');
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    const url = tunePooledDatabaseUrl(process.env.DATABASE_URL);
    super({
      ...(url ? { datasources: { db: { url } } } : {}),
      // Remote pooler round-trips often exceed Prisma's 5s interactive-transaction default.
      transactionOptions: { maxWait: 10_000, timeout: 20_000 },
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  async ping(): Promise<void> {
    await this.$queryRaw`SELECT 1`;
  }
}
