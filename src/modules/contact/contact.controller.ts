import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { UserRole } from '@prisma/client';
import { Public, ResponseMessage, Roles } from '../../common/decorators';
import { ContactService } from './contact.service';
import { ContactQueryDto, CreateContactDto, UpdateContactStatusDto } from './dto/contact.dto';

@ApiTags('Contact')
@Controller('contact')
export class PublicContactController {
  constructor(private readonly contact: ContactService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post()
  @HttpCode(201)
  @ResponseMessage('Thanks! Your message has been received.')
  create(@Body() dto: CreateContactDto) {
    return this.contact.create(dto);
  }
}

@ApiTags('Admin / Contact')
@ApiCookieAuth()
@Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
@Controller('admin/contact-messages')
export class AdminContactController {
  constructor(private readonly contact: ContactService) {}

  @Get()
  list(@Query() q: ContactQueryDto) {
    return this.contact.list(q);
  }

  @Patch(':id')
  @ResponseMessage('Message updated')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateContactStatusDto) {
    return this.contact.updateStatus(id, dto);
  }
}
