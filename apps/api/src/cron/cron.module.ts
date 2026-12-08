import { Module } from '@nestjs/common';
import { AssistantModule } from '../assistant/assistant.module';
import { NoticesModule } from '../notices/notices.module';
import { CronController } from './cron.controller';
import { CronSecretGuard } from './cron-secret.guard';

@Module({
  imports: [NoticesModule, AssistantModule],
  controllers: [CronController],
  providers: [CronSecretGuard],
})
export class CronModule {}
