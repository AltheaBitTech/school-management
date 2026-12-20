import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../auth/decorators/public.decorator';
import { DocumentsService } from './documents.service';

/**
 * Public, unauthenticated verification used by the QR code printed on documents.
 * Returns only what is already printed on the document face.
 */
@ApiTags('documents')
@Controller('public/documents')
export class DocumentVerificationController {
  constructor(private readonly documentsService: DocumentsService) {}

  @Get('verify/:code')
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Verify a generated document by its printed verification code' })
  async verify(@Param('code') code: string) {
    return this.documentsService.verifyDocument(code);
  }
}
