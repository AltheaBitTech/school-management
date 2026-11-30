import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ExamProctorEventType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  CLIENT_REPORTABLE_EVENT_TYPES,
  EXAM_MAX_EVENTS_PER_BATCH,
  EXAM_MAX_OPTIONS,
} from '../constants/exam.constants';

export class StartExamAttemptDto {
  @ApiPropertyOptional({ description: 'Token from an earlier start in this browser tab, to resume silently' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  resumeToken?: string;
}

export class ExamSessionDto {
  @ApiProperty({ description: 'Token returned by start; only the latest tab holds a valid one' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  sessionToken!: string;
}

export class SaveExamAnswerDto extends ExamSessionDto {
  @ApiProperty({ type: [String], format: 'uuid', description: 'Empty clears the answer' })
  @IsArray()
  @ArrayMaxSize(EXAM_MAX_OPTIONS)
  @IsUUID('4', { each: true })
  selectedOptionIds!: string[];
}

export class ProctorEventDto {
  @ApiProperty({ enum: CLIENT_REPORTABLE_EVENT_TYPES })
  @IsIn(CLIENT_REPORTABLE_EVENT_TYPES)
  type!: ExamProctorEventType;

  @ApiProperty({ format: 'date-time' })
  @IsDateString()
  occurredAt!: string;

  @ApiPropertyOptional({ description: 'Small context object, e.g. { "durationMs": 4200 }' })
  @IsOptional()
  @IsObject()
  details?: Record<string, unknown>;
}

export class ReportProctorEventsDto extends ExamSessionDto {
  @ApiProperty({ type: [ProctorEventDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(EXAM_MAX_EVENTS_PER_BATCH)
  @ValidateNested({ each: true })
  @Type(() => ProctorEventDto)
  events!: ProctorEventDto[];
}
