import { PackageType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, MinLength,
} from 'class-validator';

export class CreatePackageDto {
  @IsString() @MinLength(2) @MaxLength(80)
  name!: string;

  @IsOptional() @IsString() @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'slug must be lowercase letters, numbers and hyphens' }) @MaxLength(80)
  slug?: string;

  @IsString() @MaxLength(500)
  description!: string;

  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1_000_000)
  price!: number;

  @IsOptional() @IsString() @Length(3, 3) @Matches(/^[A-Z]{3}$/, { message: 'currency must be a 3-letter uppercase code' })
  currency?: string;

  @IsEnum(PackageType)
  packageType!: PackageType;

  @Type(() => Number) @IsInt() @Min(0) @Max(1000)
  numberOfVideos!: number;

  @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(200, { each: true })
  features!: string[];

  @IsOptional() @IsBoolean()
  isRecommended?: boolean;

  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(10_000)
  displayOrder?: number;
}

export class UpdatePackageDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80)
  name?: string;

  @IsOptional() @IsString() @MaxLength(500)
  description?: string;

  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1_000_000)
  price?: number;

  @IsOptional() @IsString() @Matches(/^[A-Z]{3}$/, { message: 'currency must be a 3-letter uppercase code' })
  currency?: string;

  @IsOptional() @IsEnum(PackageType)
  packageType?: PackageType;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1000)
  numberOfVideos?: number;

  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(200, { each: true })
  features?: string[];

  @IsOptional() @IsBoolean()
  isRecommended?: boolean;

  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(10_000)
  displayOrder?: number;
}
