import { Module, forwardRef } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ComplaintsModule } from '../complaints/complaints.module';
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
import { EMBEDDING_PROVIDER } from './embeddings/embedding-provider';
import { VoyageEmbeddingProvider } from './embeddings/voyage-embedding.provider';
import { KnowledgeDocumentsService } from './knowledge/knowledge-documents.service';
import { KnowledgeIndexerService } from './knowledge/knowledge-indexer.service';
import { KnowledgeRetrievalService } from './knowledge/knowledge-retrieval.service';
import { KnowledgeController } from './knowledge/knowledge.controller';
import { AssistantToolsService } from './tools/assistant-tools.service';

@Module({
  imports: [
    forwardRef(() => AuthModule),
    PermissionsModule,
    FilesModule,
    NoticesModule,
    LeaveModule,
    ComplaintsModule,
    VisitorsModule,
    StaffSelfModule,
    StudentSelfModule,
    ParentSelfModule,
  ],
  controllers: [AssistantController, KnowledgeController],
  providers: [
    PermissionsGuard,
    anthropicClientProvider,
    { provide: EMBEDDING_PROVIDER, useClass: VoyageEmbeddingProvider },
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
