import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/types/authenticated-user.types';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import {
  CreateExamDto,
  ListExamRosterQueryDto,
  ListExamsQueryDto,
  ReorderExamQuestionsDto,
  ReviewExamAttemptDto,
  SetExamTargetsDto,
  TerminateExamAttemptDto,
  UpdateExamDto,
  UpsertExamQuestionDto,
} from './dto/exam.dto';
import { ExamMonitoringService } from './exam-monitoring.service';
import { ExamsService } from './exams.service';

@ApiTags('exams')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('exams')
export class ExamsController {
  constructor(
    private readonly examsService: ExamsService,
    private readonly monitoringService: ExamMonitoringService,
  ) {}

  @Get()
  @RequirePermissions('exam.view')
  @ApiOperation({ summary: 'List exams' })
  list(@CurrentUser() user: AuthenticatedUser, @Query() query: ListExamsQueryDto) {
    return this.examsService.list(user.organizationId, query);
  }

  @Post()
  @RequirePermissions('exam.manage')
  @ApiOperation({ summary: 'Create a draft exam' })
  async create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateExamDto) {
    return { data: await this.examsService.create(user.organizationId, user, dto) };
  }

  @Get('students/:studentId/results')
  @RequirePermissions('exam.view')
  @ApiOperation({ summary: 'Released exam results for one student' })
  async studentResults(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId', ParseUUIDPipe) studentId: string,
  ) {
    return { data: await this.examsService.listStudentResults(user.organizationId, studentId) };
  }

  @Get(':id')
  @RequirePermissions('exam.view')
  @ApiOperation({ summary: 'Exam with questions (including answers) and assigned students' })
  async get(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.examsService.get(user.organizationId, id) };
  }

  @Patch(':id')
  @RequirePermissions('exam.manage')
  @ApiOperation({ summary: 'Update a draft exam' })
  async update(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateExamDto) {
    return { data: await this.examsService.update(user.organizationId, id, dto) };
  }

  @Delete(':id')
  @RequirePermissions('exam.manage')
  @ApiOperation({ summary: 'Delete a draft exam' })
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.examsService.remove(user.organizationId, id);
  }

  @Post(':id/questions')
  @RequirePermissions('exam.manage')
  @ApiOperation({ summary: 'Add a question to a draft exam' })
  async addQuestion(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpsertExamQuestionDto) {
    return { data: await this.examsService.addQuestion(user.organizationId, id, dto) };
  }

  @Put(':id/questions/order')
  @RequirePermissions('exam.manage')
  @ApiOperation({ summary: 'Reorder the questions of a draft exam' })
  async reorder(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReorderExamQuestionsDto) {
    return { data: await this.examsService.reorderQuestions(user.organizationId, id, dto) };
  }

  @Put(':id/questions/:questionId')
  @RequirePermissions('exam.manage')
  @ApiOperation({ summary: 'Replace a question of a draft exam' })
  async updateQuestion(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @Body() dto: UpsertExamQuestionDto,
  ) {
    return { data: await this.examsService.updateQuestion(user.organizationId, id, questionId, dto) };
  }

  @Delete(':id/questions/:questionId')
  @RequirePermissions('exam.manage')
  @ApiOperation({ summary: 'Remove a question from a draft exam' })
  async deleteQuestion(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('questionId', ParseUUIDPipe) questionId: string,
  ) {
    return { data: await this.examsService.deleteQuestion(user.organizationId, id, questionId) };
  }

  @Put(':id/targets')
  @RequirePermissions('exam.manage')
  @ApiOperation({ summary: 'Set which classes, sections and students sit the exam' })
  async setTargets(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SetExamTargetsDto) {
    return { data: await this.examsService.setTargets(user.organizationId, id, dto) };
  }

  @Post(':id/publish')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('exam.publish')
  async publish(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.examsService.publish(user.organizationId, id) };
  }

  @Post(':id/unpublish')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('exam.publish')
  async unpublish(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.examsService.unpublish(user.organizationId, id) };
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('exam.publish')
  async cancel(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.examsService.cancel(user.organizationId, id, user) };
  }

  @Post(':id/archive')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('exam.publish')
  async archive(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.examsService.archive(user.organizationId, id) };
  }

  @Post(':id/release-results')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('exam.publish')
  @ApiOperation({ summary: 'Let students see their scores (after the exam ends)' })
  async releaseResults(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.examsService.releaseResults(user.organizationId, id) };
  }

  @Get(':id/roster')
  @RequirePermissions('exam.monitor')
  @ApiOperation({ summary: 'Live roster: progress, online state and violations per student' })
  roster(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Query() query: ListExamRosterQueryDto) {
    return this.monitoringService.roster(user.organizationId, id, query);
  }

  @Get(':id/attempts/:attemptId')
  @RequirePermissions('exam.monitor')
  @ApiOperation({ summary: 'One attempt with its proctoring timeline' })
  attempt(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
  ) {
    return this.monitoringService.attemptDetail(user.organizationId, id, attemptId);
  }

  @Post(':id/attempts/:attemptId/terminate')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('exam.monitor')
  @ApiOperation({ summary: 'End a student attempt now (it is graded on what was answered)' })
  terminate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body() dto: TerminateExamAttemptDto,
  ) {
    return this.monitoringService.terminate(user.organizationId, id, attemptId, user, dto);
  }

  @Post(':id/attempts/:attemptId/review')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('exam.monitor')
  @ApiOperation({ summary: 'Record a misconduct decision for a finished attempt' })
  review(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body() dto: ReviewExamAttemptDto,
  ) {
    return this.monitoringService.review(user.organizationId, id, attemptId, user, dto);
  }
}
