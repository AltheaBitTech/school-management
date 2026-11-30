import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ExamQuestionType, ExamReviewOutcome, ExamStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { EXAM_MAX_DURATION_MINUTES, EXAM_MAX_OPTIONS, EXAM_MAX_ROSTER } from '../constants/exam.constants';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateExamDto {
  @ApiProperty({ example: 'Unit Test 2 — Physics' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({ example: 'Physics' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  subject?: string | null;

  @ApiPropertyOptional({ example: 'Answer all questions. Each wrong answer costs 0.25 marks.' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  instructions?: string | null;

  @ApiProperty({ format: 'date-time', description: 'Earliest time a student may start' })
  @IsDateString()
  startAt!: string;

  @ApiProperty({ format: 'date-time', description: 'Latest time; every attempt ends by then' })
  @IsDateString()
  endAt!: string;

  @ApiProperty({ example: 45 })
  @IsInt()
  @Min(1)
  @Max(EXAM_MAX_DURATION_MINUTES)
  durationMinutes!: number;

  @ApiPropertyOptional({ example: 18 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000)
  passMarks?: number | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  shuffleQuestions?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  shuffleOptions?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  requireFullscreen?: boolean;

  @ApiPropertyOptional({ default: false, description: 'Ask for the camera and check for a face in the browser' })
  @IsOptional()
  @IsBoolean()
  requireWebcam?: boolean;

  @ApiPropertyOptional({ example: 5, description: 'End the attempt once this many violations are recorded' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  violationLimit?: number | null;
}

export class UpdateExamDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  subject?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  instructions?: string | null;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString()
  startAt?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString()
  endAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(EXAM_MAX_DURATION_MINUTES)
  durationMinutes?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000)
  passMarks?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  shuffleQuestions?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  shuffleOptions?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requireFullscreen?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requireWebcam?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  violationLimit?: number | null;
}

export class ExamQuestionOptionDto {
  @ApiProperty({ example: '9.8 m/s²' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  text!: string;

  @ApiProperty()
  @IsBoolean()
  isCorrect!: boolean;
}

export class UpsertExamQuestionDto {
  @ApiProperty({ enum: ExamQuestionType })
  @IsEnum(ExamQuestionType)
  type!: ExamQuestionType;

  @ApiProperty({ example: 'What is the acceleration due to gravity on Earth?' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  text!: string;

  @ApiProperty({ example: 1 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.25)
  @Max(1000)
  marks!: number;

  @ApiPropertyOptional({ example: 0.25, default: 0 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1000)
  negativeMarks?: number;

  @ApiPropertyOptional({ description: 'Shown to students with released results' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  explanation?: string | null;

  @ApiProperty({ type: [ExamQuestionOptionDto] })
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(EXAM_MAX_OPTIONS)
  @ValidateNested({ each: true })
  @Type(() => ExamQuestionOptionDto)
  options!: ExamQuestionOptionDto[];
}

export class ReorderExamQuestionsDto {
  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayMaxSize(1000)
  @IsUUID('4', { each: true })
  questionIds!: string[];
}

export class SetExamTargetsDto {
  @ApiProperty({ type: [String], format: 'uuid', description: 'Whole classes / programs / courses' })
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('4', { each: true })
  classIds!: string[];

  @ApiProperty({ type: [String], format: 'uuid', description: 'Sections / divisions / batches' })
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  sectionIds!: string[];

  @ApiProperty({ type: [String], format: 'uuid', description: 'Individually picked students' })
  @IsArray()
  @ArrayMaxSize(EXAM_MAX_ROSTER)
  @IsUUID('4', { each: true })
  studentIds!: string[];
}

export class ListExamsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ExamStatus })
  @IsOptional()
  @IsEnum(ExamStatus)
  status?: ExamStatus;

  @ApiPropertyOptional({ description: 'Matches title or subject' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  search?: string;
}

export const ROSTER_FILTERS = ['NOT_STARTED', 'IN_PROGRESS', 'FINISHED', 'TERMINATED', 'FLAGGED'] as const;
export type RosterFilter = (typeof ROSTER_FILTERS)[number];

export const ROSTER_SORTS = ['violations', 'name', 'score'] as const;
export type RosterSort = (typeof ROSTER_SORTS)[number];

export class ListExamRosterQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ default: 100, minimum: 1, maximum: 500 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  override pageSize: number = 100;

  @ApiPropertyOptional({ enum: ROSTER_FILTERS })
  @IsOptional()
  @IsIn(ROSTER_FILTERS)
  filter?: RosterFilter;

  @ApiPropertyOptional({ enum: ROSTER_SORTS, default: 'violations' })
  @IsOptional()
  @IsIn(ROSTER_SORTS)
  sort: RosterSort = 'violations';
}

export class TerminateExamAttemptDto {
  @ApiProperty({ example: 'Seen using a phone during the exam' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class ReviewExamAttemptDto {
  @ApiProperty({ enum: ExamReviewOutcome })
  @IsEnum(ExamReviewOutcome)
  outcome!: ExamReviewOutcome;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  note?: string | null;
}
