import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.types';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { AssistantFeatureGuard } from '../../common/features/assistant-feature.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { ASSISTANT_PERMISSIONS } from '../constants/assistant.constants';
import { CreateKnowledgeDocumentDto } from '../dto/assistant.dto';
import { KnowledgeDocumentsService } from './knowledge-documents.service';

@ApiTags('assistant')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard, AssistantFeatureGuard)
@Controller('assistant/knowledge-documents')
export class KnowledgeController {
  constructor(private readonly documents: KnowledgeDocumentsService) {}

  @Get()
  @RequirePermissions(ASSISTANT_PERMISSIONS.KNOWLEDGE_VIEW)
  @ApiOperation({ summary: 'List documents the assistant answers from' })
  list(@CurrentUser() user: AuthenticatedUser, @Query() query: PaginationQueryDto) {
    return this.documents.list(user.organizationId, query);
  }

  @Post()
  @RequirePermissions(ASSISTANT_PERMISSIONS.KNOWLEDGE_MANAGE)
  @ApiOperation({ summary: 'Add an uploaded PDF to the assistant and index it' })
  async create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateKnowledgeDocumentDto) {
    return { data: await this.documents.create(user, dto) };
  }

  @Post(':id/reindex')
  @RequirePermissions(ASSISTANT_PERMISSIONS.KNOWLEDGE_MANAGE)
  @ApiOperation({ summary: 'Re-extract and re-embed a knowledge document' })
  async reindex(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.documents.reindex(user.organizationId, id) };
  }

  @Post(':id/archive')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(ASSISTANT_PERMISSIONS.KNOWLEDGE_MANAGE)
  @ApiOperation({ summary: 'Archive a knowledge document and remove it from the assistant' })
  async archive(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.documents.archive(user.organizationId, id);
  }
}
