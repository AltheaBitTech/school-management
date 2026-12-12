import { Logger, Module, Provider, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ComplaintsModule } from '../complaints/complaints.module';
import { EventsModule } from '../events/events.module';
import { FilesModule } from '../files/files.module';
import { LeaveModule } from '../leave/leave.module';
import { NoticesModule } from '../notices/notices.module';
import { ParentSelfModule } from '../parent-self/parent-self.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { StaffSelfModule } from '../staff-self/staff-self.module';
import { StudentSelfModule } from '../student-self/student-self.module';
import { VisitorsModule } from '../visitors/visitors.module';
import { AssistantConversationsService } from './assistant-conversations.service';
import { AssistantController } from './assistant.controller';
import { AssistantChatService } from './chat/assistant-chat.service';
import { anthropicClientProvider } from './claude/claude-client.provider';
import { EMBEDDING_PROVIDER, EmbeddingProvider } from './embeddings/embedding-provider';
import { OllamaEmbeddingProvider } from './embeddings/ollama-embedding.provider';
import { VoyageEmbeddingProvider } from './embeddings/voyage-embedding.provider';
import { KnowledgeDocumentsService } from './knowledge/knowledge-documents.service';
import { KnowledgeIndexerService } from './knowledge/knowledge-indexer.service';
import { KnowledgeRetrievalService } from './knowledge/knowledge-retrieval.service';
import { KnowledgeController } from './knowledge/knowledge.controller';
import { AnthropicLlmProvider } from './llm/anthropic-llm.provider';
import { ASSISTANT_LLM_PROVIDER, AssistantLlmProvider } from './llm/llm-provider';
import { OllamaLlmProvider } from './llm/ollama-llm.provider';
import { AssistantToolsService } from './tools/assistant-tools.service';
import { ASSISTANT_CONFIG_KEY, AssistantConfig } from '../config/assistant.configuration';

const logger = new Logger('AssistantModule');

function readConfig(configService: ConfigService): AssistantConfig | undefined {
  return configService.get<AssistantConfig>(ASSISTANT_CONFIG_KEY);
}

function warnIfOllamaInProduction(kind: string): void {
  if (process.env.NODE_ENV === 'production') {
    logger.warn(`The assistant ${kind} provider is Ollama in production; it is meant for local testing only.`);
  }
}

/** Claude by default; ASSISTANT_LLM_PROVIDER=ollama switches to a local model for development. */
const llmProvider: Provider = {
  provide: ASSISTANT_LLM_PROVIDER,
  inject: [ConfigService, AnthropicLlmProvider, OllamaLlmProvider],
  useFactory: (
    configService: ConfigService,
    anthropic: AnthropicLlmProvider,
    ollama: OllamaLlmProvider,
  ): AssistantLlmProvider => {
    if (readConfig(configService)?.llmProvider === 'ollama') {
      warnIfOllamaInProduction('chat');
      return ollama;
    }
    return anthropic;
  },
};

/** Voyage by default; ASSISTANT_EMBEDDING_PROVIDER=ollama switches to local embeddings. */
const embeddingProvider: Provider = {
  provide: EMBEDDING_PROVIDER,
  inject: [ConfigService, VoyageEmbeddingProvider, OllamaEmbeddingProvider],
  useFactory: (
    configService: ConfigService,
    voyage: VoyageEmbeddingProvider,
    ollama: OllamaEmbeddingProvider,
  ): EmbeddingProvider => {
    if (readConfig(configService)?.embeddingProvider === 'ollama') {
      warnIfOllamaInProduction('embedding');
      return ollama;
    }
    return voyage;
  },
};

@Module({
  imports: [
    forwardRef(() => AuthModule),
    PermissionsModule,
    FilesModule,
    NoticesModule,
    LeaveModule,
    ComplaintsModule,
    EventsModule,
    VisitorsModule,
    StaffSelfModule,
    StudentSelfModule,
    ParentSelfModule,
  ],
  controllers: [AssistantController, KnowledgeController],
  providers: [
    PermissionsGuard,
    anthropicClientProvider,
    AnthropicLlmProvider,
    OllamaLlmProvider,
    llmProvider,
    VoyageEmbeddingProvider,
    OllamaEmbeddingProvider,
    embeddingProvider,
    KnowledgeIndexerService,
    KnowledgeRetrievalService,
    KnowledgeDocumentsService,
    AssistantToolsService,
    AssistantConversationsService,
    AssistantChatService,
  ],
  exports: [KnowledgeIndexerService],
})
export class AssistantModule {}
