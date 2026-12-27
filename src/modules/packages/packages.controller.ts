import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Public, ResponseMessage, Roles } from '../../common/decorators';
import { CreatePackageDto, UpdatePackageDto } from './dto/package.dto';
import { PackagesService } from './packages.service';

@ApiTags('Packages')
@Controller('packages')
export class PublicPackagesController {
  constructor(private readonly packages: PackagesService) {}

  @Public()
  @Get()
  @ResponseMessage('Packages retrieved')
  list() {
    return this.packages.listActive();
  }
}

@ApiTags('Admin / Packages')
@ApiCookieAuth()
@Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
@Controller('admin/packages')
export class AdminPackagesController {
  constructor(private readonly packages: PackagesService) {}

  @Get()
  list() {
    return this.packages.listAll();
  }

  @Post()
  @Roles(UserRole.SUPER_ADMIN)
  @ResponseMessage('Package created')
  create(@Body() dto: CreatePackageDto) {
    return this.packages.create(dto);
  }

  @Patch(':id')
  @ResponseMessage('Package updated')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePackageDto) {
    return this.packages.update(id, dto);
  }
}
