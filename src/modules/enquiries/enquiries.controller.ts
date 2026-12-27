import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { UserRole } from '@prisma/client';
import { CurrentUser, Public, ResponseMessage, Roles } from '../../common/decorators';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user';
import { AssignEnquiryDto, CreateEnquiryDto, CreateNoteDto, EnquiryQueryDto, UpdateEnquiryStatusDto } from './dto/enquiry.dto';
import { EnquiriesService } from './enquiries.service';

const KEY_PATTERN = /^[A-Za-z0-9_-]{16,100}$/;

@ApiTags('Enquiries')
@Controller('enquiries')
export class PublicEnquiriesController {
  constructor(private readonly enquiries: EnquiriesService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post()
  @HttpCode(201)
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'Client-generated unique key (16-100 chars). Retrying with the same key never creates a duplicate.' })
  @ResponseMessage('Enquiry submitted successfully')
  create(@Body() dto: CreateEnquiryDto, @Headers('idempotency-key') key?: string) {
    if (!key || !KEY_PATTERN.test(key)) throw new BadRequestException('A valid Idempotency-Key header (16-100 characters: letters, numbers, - and _) is required');
    return this.enquiries.createPublic(dto, key);
  }
}

@ApiTags('Admin / Enquiries')
@ApiCookieAuth()
@Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
@Controller('admin/enquiries')
export class AdminEnquiriesController {
  constructor(private readonly enquiries: EnquiriesService) {}

  @Get()
  list(@Query() q: EnquiryQueryDto) {
    return this.enquiries.list(q);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.enquiries.getById(id);
  }

  @Patch(':id/status')
  @ResponseMessage('Status updated')
  updateStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEnquiryStatusDto, @CurrentUser() user: AuthenticatedUser) {
    return this.enquiries.updateStatus(id, dto.status, user.id);
  }

  @Patch(':id/assign')
  @ResponseMessage('Enquiry assigned')
  assign(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignEnquiryDto) {
    return this.enquiries.assign(id, dto.assignedToId);
  }

  @Post(':id/notes')
  @ResponseMessage('Note added')
  addNote(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateNoteDto, @CurrentUser() user: AuthenticatedUser) {
    return this.enquiries.addNote(id, user.id, dto.content);
  }

  @Get(':id/notes')
  notes(@Param('id', ParseUUIDPipe) id: string) {
    return this.enquiries.listNotes(id);
  }

  @Get(':id/history')
  history(@Param('id', ParseUUIDPipe) id: string) {
    return this.enquiries.history(id);
  }

  @Get(':id/assets')
  assets(@Param('id', ParseUUIDPipe) id: string) {
    return this.enquiries.listAssets(id);
  }
}

@ApiTags('Admin / Dashboard')
@ApiCookieAuth()
@Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
@Controller('admin/dashboard')
export class AdminDashboardController {
  constructor(private readonly enquiries: EnquiriesService) {}

  @Get()
  dashboard() {
    return this.enquiries.dashboard();
  }
}
