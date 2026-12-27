import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import type { CookieOptions, Request, Response } from 'express';
import { ACCESS_COOKIE, CSRF_COOKIE, REFRESH_COOKIE, REFRESH_COOKIE_PATH } from '../../common/constants';
import { Env } from '../../config/env';
import { IssuedTokens } from './auth.service';

export class AuthCookies {
  private readonly secure: boolean;
  private readonly domain?: string;

  constructor(config: ConfigService<Env, true>) {
    this.secure = config.get('NODE_ENV', { infer: true }) === 'production';
    this.domain = config.get('COOKIE_DOMAIN', { infer: true });
  }

  private base(): CookieOptions {
    // reelpartner.ai and api.reelpartner.ai are same-site, so SameSite=Lax keeps cookies first-party and CSRF-resistant.
    return { secure: this.secure, sameSite: 'lax', domain: this.domain };
  }

  set(res: Response, t: IssuedTokens): void {
    res.cookie(ACCESS_COOKIE, t.accessToken, { ...this.base(), httpOnly: true, path: '/', maxAge: t.accessMaxAgeMs });
    res.cookie(REFRESH_COOKIE, t.refreshToken, { ...this.base(), httpOnly: true, path: REFRESH_COOKIE_PATH, maxAge: t.refreshMaxAgeMs });
    // Readable by the frontend so it can echo it in the X-CSRF-Token header (double-submit).
    res.cookie(CSRF_COOKIE, randomBytes(24).toString('base64url'), { ...this.base(), httpOnly: false, path: '/', maxAge: t.refreshMaxAgeMs });
  }

  clear(res: Response): void {
    res.clearCookie(ACCESS_COOKIE, { ...this.base(), httpOnly: true, path: '/' });
    res.clearCookie(REFRESH_COOKIE, { ...this.base(), httpOnly: true, path: REFRESH_COOKIE_PATH });
    res.clearCookie(CSRF_COOKIE, { ...this.base(), path: '/' });
  }

  refreshToken(req: Request): string | undefined {
    return (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];
  }
}
