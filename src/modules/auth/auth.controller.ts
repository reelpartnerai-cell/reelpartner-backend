import { Body, Controller, Get, HttpCode, Patch, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentUser, Public, ResponseMessage, SkipCsrf } from '../../common/decorators';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user';
import { Env } from '../../config/env';
import { AuthCookies } from './auth.cookies';
import { AuthService } from './auth.service';
import { ChangePasswordDto, LoginDto } from './dto/auth.dto';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  private readonly cookies: AuthCookies;

  constructor(
    private readonly auth: AuthService,
    config: ConfigService<Env, true>,
  ) {
    this.cookies = new AuthCookies(config);
  }

  @Public()
  @SkipCsrf()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  @ResponseMessage('Logged in')
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const { user, tokens } = await this.auth.login(dto.email, dto.password);
    this.cookies.set(res, tokens);
    return { user };
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  @ResponseMessage('Session refreshed')
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      const { user, tokens } = await this.auth.refresh(this.cookies.refreshToken(req));
      this.cookies.set(res, tokens);
      return { user };
    } catch (e) {
      this.cookies.clear(res);
      throw e;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  @ResponseMessage('Logged out')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(this.cookies.refreshToken(req));
    this.cookies.clear(res);
  }

  @ApiCookieAuth()
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) {
    return { user: this.auth.profile(user) };
  }

  @ApiCookieAuth()
  @Patch('change-password')
  @ResponseMessage('Password changed. Please sign in again.')
  async changePassword(@CurrentUser() user: AuthenticatedUser, @Body() dto: ChangePasswordDto, @Res({ passthrough: true }) res: Response) {
    await this.auth.changePassword(user.id, dto.currentPassword, dto.newPassword);
    this.cookies.clear(res);
  }
}
