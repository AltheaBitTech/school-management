import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional, IsUUID } from 'class-validator';

export class AssignStudentFeeBulkDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  feeStructureId!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Assign to every active student in this section' })
  @IsOptional()
  @IsUUID()
  sectionId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Assign to every active student in this class' })
  @IsOptional()
  @IsUUID()
  classId?: string;

  @ApiPropertyOptional({ example: '2026-06-15' })
  @IsOptional()
  @IsDateString()
  dueDate?: string;
}
