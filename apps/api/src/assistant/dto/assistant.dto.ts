import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsNotEmpty, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { ASSISTANT_LIMITS } from '../constants/assistant.constants';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class SendAssistantMessageDto {
  @ApiProperty({ maxLength: ASSISTANT_LIMITS.maxUserMessageLength })
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Type a message' })
  @MaxLength(ASSISTANT_LIMITS.maxUserMessageLength, {
    message: `Messages can be at most ${ASSISTANT_LIMITS.maxUserMessageLength} characters`,
  })
  message!: string;
}

export class CreateKnowledgeDocumentDto {
  @ApiProperty({ description: 'A PDF uploaded through the files API' })
  @IsUUID()
  fileId!: string;

  @ApiProperty({ maxLength: 200 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Title is required' })
  @MaxLength(200)
  title!: string;

  @ApiPropertyOptional({
    type: [String],
    description: 'Role codes that may see this document. Empty means every role.',
  })
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @Matches(/^[A-Z0-9_]{2,64}$/, { each: true, message: 'Invalid role code' })
  audienceRoleCodes: string[] = [];
}
