import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { KnowledgeIndexerService } from '../assistant/knowledge/knowledge-indexer.service';
import { FeatureFlagsService } from '../common/features/feature-flags.service';
import { NoticesService } from '../notices/notices.service';
import { CronSecretGuard } from './cron-secret.guard';

@ApiTags('cron')
@Controller('cron')
export class CronController {
  constructor(
    private readonly noticesService: NoticesService,
    private readonly knowledgeIndexer: KnowledgeIndexerService,
    private readonly featureFlags: FeatureFlagsService,
  ) {}

  @Get('publish-scheduled-notices')
  @UseGuards(CronSecretGuard)
  @ApiOperation({
    summary: 'Publish due scheduled notices (Vercel Cron — no Redis/BullMQ)',
  })
  async publishScheduledNotices() {
    const result = await this.noticesService.publishDueScheduledNotices();
    return { data: result };
  }

  @Get('assistant-reindex')
  @UseGuards(CronSecretGuard)
  @ApiOperation({
    summary: 'Index product help, new or edited published notices, and pending knowledge documents for the AI assistant',
  })
  async reindexAssistantKnowledge() {
    if (!this.featureFlags.isAssistantEnabled()) {
      return { data: { skipped: true, reason: 'assistant disabled' } };
    }
    const result = await this.knowledgeIndexer.runScheduledReindex();
    return { data: result };
  }
}
