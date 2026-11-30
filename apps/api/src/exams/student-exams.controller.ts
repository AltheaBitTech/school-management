import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Ip,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/types/authenticated-user.types';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import {
  ExamSessionDto,
  ReportProctorEventsDto,
  SaveExamAnswerDto,
  StartExamAttemptDto,
} from './dto/exam-attempt.dto';
import { ExamAttemptsService } from './exam-attempts.service';

/**
 * Student exam runtime. The answer/heartbeat/event endpoints skip the per-IP throttle: a
 * computer lab behind one NAT address would otherwise trip it within a minute. They are
 * authenticated, bound to one attempt via the session token, and bounded in payload size.
 */
@ApiTags('student-exams')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('student-self')
export class StudentExamsController {
  constructor(private readonly attempts: ExamAttemptsService) {}

  @Get('exams')
  @RequirePermissions('student.self.exam.take')
  @ApiOperation({ summary: 'Exams assigned to the authenticated student' })
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.attempts.listForStudent(user);
  }

  @Get('exams/:examId')
  @RequirePermissions('student.self.exam.take')
  get(@CurrentUser() user: AuthenticatedUser, @Param('examId', ParseUUIDPipe) examId: string) {
    return this.attempts.getForStudent(user, examId);
  }

  @Post('exams/:examId/start')
  @HttpCode(HttpStatus.OK)
  @SkipThrottle()
  @RequirePermissions('student.self.exam.take')
  @ApiOperation({ summary: 'Start or resume the attempt; returns the question paper and a session token' })
  start(
    @CurrentUser() user: AuthenticatedUser,
    @Param('examId', ParseUUIDPipe) examId: string,
    @Body() dto: StartExamAttemptDto,
    @Ip() ipAddress: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.attempts.start(user, examId, dto, { ipAddress, userAgent });
  }

  @Get('exams/:examId/result')
  @RequirePermissions('student.self.exam.take')
  @ApiOperation({ summary: 'Own released result with correct answers' })
  result(@CurrentUser() user: AuthenticatedUser, @Param('examId', ParseUUIDPipe) examId: string) {
    return this.attempts.getResult(user, examId);
  }

  @Put('exam-attempts/:attemptId/answers/:questionId')
  @SkipThrottle()
  @RequirePermissions('student.self.exam.take')
  saveAnswer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @Body() dto: SaveExamAnswerDto,
  ) {
    return this.attempts.saveAnswer(user, attemptId, questionId, dto);
  }

  @Post('exam-attempts/:attemptId/heartbeat')
  @HttpCode(HttpStatus.OK)
  @SkipThrottle()
  @RequirePermissions('student.self.exam.take')
  heartbeat(
    @CurrentUser() user: AuthenticatedUser,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body() dto: ExamSessionDto,
  ) {
    return this.attempts.heartbeat(user, attemptId, dto);
  }

  @Post('exam-attempts/:attemptId/events')
  @HttpCode(HttpStatus.OK)
  @SkipThrottle()
  @RequirePermissions('student.self.exam.take')
  @ApiOperation({ summary: 'Report proctoring events (tab switches, fullscreen exits, face checks…)' })
  reportEvents(
    @CurrentUser() user: AuthenticatedUser,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body() dto: ReportProctorEventsDto,
  ) {
    return this.attempts.reportEvents(user, attemptId, dto);
  }

  @Post('exam-attempts/:attemptId/submit')
  @HttpCode(HttpStatus.OK)
  @SkipThrottle()
  @RequirePermissions('student.self.exam.take')
  submit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('attemptId', ParseUUIDPipe) attemptId: string,
    @Body() dto: ExamSessionDto,
  ) {
    return this.attempts.submit(user, attemptId, dto);
  }
}
