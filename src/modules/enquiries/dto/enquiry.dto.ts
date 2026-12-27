import { AssetType, ContactMethod, CreationMode, EnquiryStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, Equals, IsArray, IsBoolean, IsEmail, IsEnum, IsInt, IsISO8601, IsOptional, IsString, IsUUID, IsUrl, Matches,
  Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested,
} from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto';

/** Trims strings; empty strings become undefined so optional form fields behave. */
const Clean = () =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? (value.trim() === '' ? undefined : value.trim()) : value));
const URL_OPTS = { protocols: ['http', 'https'], require_protocol: true };
const PHONE = /^\+?[0-9 ()-]{7,24}$/;

export class DeclaredAssetDto {
  @IsString() @MaxLength(260) publicId!: string;
  @Clean() @IsString() @MinLength(1) @MaxLength(200) fileName!: string;
  @IsEnum(AssetType) assetType!: AssetType;
}

export class CreateEnquiryDto {
  @IsEnum(CreationMode) creationMode!: CreationMode;

  @Clean() @IsString() @MinLength(2) @MaxLength(150) businessName!: string;

  @ValidateIf((o: CreateEnquiryDto) => o.creationMode === CreationMode.BUSINESS_WEBSITE || o.businessWebsite !== undefined)
  @Clean() @IsUrl(URL_OPTS, { message: 'Please enter a valid website URL starting with http:// or https://' }) @MaxLength(500)
  businessWebsite?: string;

  @ValidateIf((o: CreateEnquiryDto) => o.creationMode === CreationMode.BUSINESS_DESCRIPTION || o.businessDescription !== undefined)
  @Clean() @IsString() @MinLength(20, { message: 'Please describe your business in at least 20 characters' }) @MaxLength(3000)
  businessDescription?: string;

  @Clean() @IsString() @MinLength(2) @MaxLength(80) industry!: string;

  @IsOptional() @Clean() @IsString() @MaxLength(150) productName?: string;

  @IsOptional() @Clean() @IsUrl(URL_OPTS, { message: 'Please enter a valid reel URL starting with http:// or https://' }) @MaxLength(500)
  referenceUrl?: string;

  @IsOptional() @Clean() @IsString() @MaxLength(2000) referenceDescription?: string;
  @IsOptional() @Clean() @IsString() @MaxLength(500) targetAudience?: string;
  @IsOptional() @Clean() @IsString() @MaxLength(80) targetCountry?: string;
  @IsOptional() @Clean() @IsString() @MaxLength(40) preferredLanguage?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(5) @Max(180) videoDuration?: number;

  @IsOptional() @Clean() @IsString() @MaxLength(200) marketingObjective?: string;
  @IsOptional() @Clean() @IsString() @MaxLength(3000) additionalRequirements?: string;

  @Clean() @IsString() @MinLength(2) @MaxLength(100) customerName!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: 'Please enter a valid email address' }) @MaxLength(200)
  customerEmail!: string;

  @ValidateIf((o: CreateEnquiryDto) => o.preferredContactMethod === ContactMethod.WHATSAPP || o.whatsappNumber !== undefined)
  @Clean() @Matches(PHONE, { message: 'Please enter a valid WhatsApp number, including country code' })
  whatsappNumber?: string;

  @Clean() @IsString() @MinLength(2) @MaxLength(80) country!: string;

  @IsEnum(ContactMethod) preferredContactMethod!: ContactMethod;

  /** Slug of an active package, e.g. "three-reels". */
  @IsOptional() @Clean() @IsString() @MaxLength(80) packageSlug?: string;

  @Equals(true, { message: 'You must consent to us contacting you about this request' }) consentGiven!: boolean;
  @IsOptional() @IsBoolean() assetPermissionConfirmed?: boolean;

  @IsOptional() @Clean() @IsString() @MaxLength(200) utmSource?: string;
  @IsOptional() @Clean() @IsString() @MaxLength(200) utmMedium?: string;
  @IsOptional() @Clean() @IsString() @MaxLength(200) utmCampaign?: string;
  @IsOptional() @Clean() @IsString() @MaxLength(200) utmContent?: string;
  @IsOptional() @Clean() @IsString() @MaxLength(200) utmTerm?: string;

  @IsOptional() @IsString() @MaxLength(2000) uploadSessionToken?: string;

  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => DeclaredAssetDto)
  assets?: DeclaredAssetDto[];
}

export class UpdateEnquiryStatusDto {
  @IsEnum(EnquiryStatus) status!: EnquiryStatus;
}

export class AssignEnquiryDto {
  /** null un-assigns the enquiry. */
  @ValidateIf((_, v) => v !== null) @IsUUID() assignedToId!: string | null;
}

export class CreateNoteDto {
  @Clean() @IsString() @MinLength(1) @MaxLength(4000) content!: string;
}

export class EnquiryQueryDto extends PaginationDto {
  /** Free-text search across reference, customer, email, business. */
  @IsOptional() @Clean() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsEnum(EnquiryStatus) status?: EnquiryStatus;
  @IsOptional() @Clean() @IsString() @MaxLength(80) industry?: string;
  @IsOptional() @Clean() @IsString() @MaxLength(80) country?: string;
  @IsOptional() @IsEnum(CreationMode) creationMode?: CreationMode;
  @IsOptional() @IsUUID() packageId?: string;
  @IsOptional() @IsUUID() assignedToId?: string;
  @IsOptional() @IsISO8601({ strict: true }) dateFrom?: string;
  @IsOptional() @IsISO8601({ strict: true }) dateTo?: string;
  @IsOptional() @Clean() @IsString() @MaxLength(100) customerName?: string;
  @IsOptional() @Clean() @IsString() @MaxLength(200) customerEmail?: string;
  @IsOptional() @Clean() @IsString() @MaxLength(40) referenceNumber?: string;
}
