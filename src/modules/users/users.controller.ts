import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { ResponseMessage, Roles } from '../../common/decorators';
import { CreateAdminUserDto } from './dto/user.dto';
import { UsersService } from './users.service';

@ApiTags('Admin / Users')
@ApiCookieAuth()
@Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
@Controller('admin/users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list() {
    return this.users.list();
  }

  /** Only a SUPER_ADMIN can add further administrators; there is no public registration. */
  @Post()
  @Roles(UserRole.SUPER_ADMIN)
  @ResponseMessage('Administrator created')
  create(@Body() dto: CreateAdminUserDto) {
    return this.users.create(dto);
  }
}
