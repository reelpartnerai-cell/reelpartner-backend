import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, IsUrl, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto';

const URL_OPTS = { protocols: ['http', 'https'], require_protocol: true, require_tld: false };

export class CreatePortfolioDto {
  @IsString() @MinLength(2) @MaxLength(120) title!: string;
  @IsOptional() @IsString() @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'slug must be lowercase letters, numbers and hyphens' }) @MaxLength(100) slug?: string;
  @IsString() @MaxLength(1000) description!: string;
  @IsString() @MaxLength(80) industry!: string;
  @IsString() @MaxLength(80) category!: string;
  @IsUrl(URL_OPTS) @MaxLength(1000) thumbnailUrl!: string;
  @IsUrl(URL_OPTS) @MaxLength(1000) videoUrl!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(600) duration?: number;
  @IsOptional() @IsBoolean() isConcept?: boolean;
  @IsOptional() @IsBoolean() isFeatured?: boolean;
  @IsOptional() @IsBoolean() isPublished?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(10_000) displayOrder?: number;
}

export class UpdatePortfolioDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) title?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsString() @MaxLength(80) industry?: string;
  @IsOptional() @IsString() @MaxLength(80) category?: string;
  @IsOptional() @IsUrl(URL_OPTS) @MaxLength(1000) thumbnailUrl?: string;
  @IsOptional() @IsUrl(URL_OPTS) @MaxLength(1000) videoUrl?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(600) duration?: number;
  @IsOptional() @IsBoolean() isConcept?: boolean;
  @IsOptional() @IsBoolean() isFeatured?: boolean;
  @IsOptional() @IsBoolean() isPublished?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(10_000) displayOrder?: number;
}

export class PortfolioQueryDto extends PaginationDto {
  @IsOptional() @IsString() @MaxLength(80) industry?: string;
  @IsOptional() @Transform(({ value }) => value === 'true' || value === true) @IsBoolean() featured?: boolean;
}
