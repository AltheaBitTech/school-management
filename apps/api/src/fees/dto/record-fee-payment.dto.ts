import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FeePaymentMethod } from '@prisma/client';
import { IsEnum, IsNumber, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { FEE_DATE_PATTERN } from '../constants/fee.constants';

export class RecordFeePaymentDto {
  @ApiProperty({ example: 10000 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount!: number;

  @ApiProperty({ example: '2026-05-01' })
  @Matches(FEE_DATE_PATTERN, { message: 'Payment date must use YYYY-MM-DD format' })
  paymentDate!: string;

  @ApiProperty({ enum: FeePaymentMethod, example: FeePaymentMethod.CASH })
  @IsEnum(FeePaymentMethod)
  paymentMethod!: FeePaymentMethod;

  @ApiPropertyOptional({ example: 'TXN-123456' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;

  @ApiPropertyOptional({ example: 'Collected at front office' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
