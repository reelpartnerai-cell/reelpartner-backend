import { ContactMessageStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEmail, IsEnum, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateContactDto {
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(100) fullName!: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value)) @IsEmail({}, { message: 'Please enter a valid email address' }) email!: string;
  @IsOptional() @Transform(trim) @Matches(/^\+?[0-9 ()-]{6,24}$/, { message: 'Please enter a valid phone number' }) phone?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(120) companyName?: string;
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(150) subject!: string;
  @Transform(trim) @IsString() @MinLength(10, { message: 'Please write at least 10 characters' }) @MaxLength(4000) message!: string;
}

export class UpdateContactStatusDto {
  @IsEnum(ContactMessageStatus) status!: ContactMessageStatus;
}

export class ContactQueryDto extends PaginationDto {
  @IsOptional() @IsEnum(ContactMessageStatus) status?: ContactMessageStatus;
}
