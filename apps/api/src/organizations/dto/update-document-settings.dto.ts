import { IsBoolean, IsOptional, IsString, IsUUID, Matches, MaxLength, ValidateIf } from 'class-validator';

export class UpdateDocumentSettingsDto {
  @IsBoolean()
  showPhoto!: boolean;

  @IsBoolean()
  showCode!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  footerLine?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @Matches(/^#[0-9a-fA-F]{6}$/, { message: 'Accent colour must be a hex value such as #0f2044' })
  accentColor?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  signatoryName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  signatoryDesignation?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  affiliationNumber?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @Matches(/^[A-Za-z0-9]{2,12}$/, { message: 'Reference prefix must be 2 to 12 letters or digits' })
  referencePrefix?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  receiptTerms?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== '')
  @IsUUID()
  sealFileId?: string | null;
}
