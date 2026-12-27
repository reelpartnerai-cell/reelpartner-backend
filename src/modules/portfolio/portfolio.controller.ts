import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Public, ResponseMessage, Roles } from '../../common/decorators';
import { CreatePortfolioDto, PortfolioQueryDto, UpdatePortfolioDto } from './dto/portfolio.dto';
import { PortfolioService } from './portfolio.service';

@ApiTags('Portfolio')
@Controller('portfolio')
export class PublicPortfolioController {
  constructor(private readonly portfolio: PortfolioService) {}

  @Public()
  @Get()
  @ResponseMessage('Portfolio retrieved')
  list(@Query() q: PortfolioQueryDto) {
    return this.portfolio.listPublished(q);
  }

  @Public()
  @Get(':slug')
  @ResponseMessage('Portfolio item retrieved')
  get(@Param('slug') slug: string) {
    return this.portfolio.getPublishedBySlug(slug);
  }
}

@ApiTags('Admin / Portfolio')
@ApiCookieAuth()
@Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
@Controller('admin/portfolio')
export class AdminPortfolioController {
  constructor(private readonly portfolio: PortfolioService) {}

  @Get()
  list(@Query() q: PortfolioQueryDto) {
    return this.portfolio.listAll(q);
  }

  @Post()
  @ResponseMessage('Portfolio item created')
  create(@Body() dto: CreatePortfolioDto) {
    return this.portfolio.create(dto);
  }

  @Patch(':id')
  @ResponseMessage('Portfolio item updated')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePortfolioDto) {
    return this.portfolio.update(id, dto);
  }

  @Delete(':id')
  @Roles(UserRole.SUPER_ADMIN)
  @HttpCode(200)
  @ResponseMessage('Portfolio item deleted')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.portfolio.remove(id);
  }
}
