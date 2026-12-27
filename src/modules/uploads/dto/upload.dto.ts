import { AssetType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class EnquirySignatureDto {
  /** Omit on the first file; reuse the returned token for the remaining files of the same submission. */
  @IsOptional() @IsString() @MaxLength(2000)
  sessionToken?: string;

  @IsEnum(AssetType)
  assetType!: AssetType;

  @Transform(trim) @IsString() @MaxLength(200)
  fileName!: string;

  @IsString() @MaxLength(100)
  mimeType!: string;

  @Type(() => Number) @IsInt() @Min(1) @Max(100 * 1024 * 1024)
  fileSize!: number;
}

export class PortfolioSignatureDto {
  @IsIn(['thumbnail', 'video'])
  kind!: 'thumbnail' | 'video';

  @IsString() @MaxLength(100)
  mimeType!: string;

  @Type(() => Number) @IsInt() @Min(1) @Max(100 * 1024 * 1024)
  fileSize!: number;
}
