import { IsSupportedDate } from '../../common/decorators/is-supported-date.decorator';
import { IsHalfDayAmount } from '../decorators/is-half-day-amount.decorator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsNumber,
  IsOptional,
  IsUUID,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { MAX_BULK_LEAVE_BALANCE_STAFF } from '../constants/leave.constants';

export class CreateLeaveBalanceDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  staffId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  leaveTypeId!: string;

  @ApiProperty({ example: '2026-01-01' })
  @IsSupportedDate()
  periodStart!: string;

  @ApiProperty({ example: '2026-12-31' })
  @IsSupportedDate()
  periodEnd!: string;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsHalfDayAmount()
  @Min(0)
  openingBalance?: number;

  @ApiProperty({ example: 12 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsHalfDayAmount()
  @Min(0)
  allocatedAmount!: number;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsHalfDayAmount()
  @Min(0)
  adjustmentAmount?: number;
}

export class BulkCreateLeaveBalancesDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  leaveTypeId!: string;

  @ApiProperty({ type: [String], format: 'uuid', maxItems: MAX_BULK_LEAVE_BALANCE_STAFF })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BULK_LEAVE_BALANCE_STAFF)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  staffIds!: string[];

  @ApiProperty({ example: '2026-01-01' })
  @IsSupportedDate()
  periodStart!: string;

  @ApiProperty({ example: '2026-12-31' })
  @IsSupportedDate()
  periodEnd!: string;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsHalfDayAmount()
  @Min(0)
  openingBalance?: number;

  @ApiProperty({ example: 12 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsHalfDayAmount()
  @Min(0)
  allocatedAmount!: number;
}

export class ListLeaveBalancesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  leaveTypeId?: string;
}
