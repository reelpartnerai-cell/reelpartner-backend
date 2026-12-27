import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { timingSafeEqual } from 'crypto';
import type { Request } from 'express';
import { corsOrigins, Env } from '../../config/env';
import { ACCESS_COOKIE, CSRF_COOKIE, CSRF_HEADER, REFRESH_COOKIE } from '../constants';
import { SKIP_CSRF_KEY } from '../decorators';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection for cookie-authenticated requests.
 *  1. Double-submit token: `X-CSRF-Token` header must equal the `rp_csrf` cookie.
 *  2. If the browser sent an Origin header it must be on the CORS allowlist.
 * Requests that carry no auth cookie (public form submissions) are not subject to CSRF.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  private readonly allowedOrigins: string[];

  constructor(
    private readonly reflector: Reflector,
    config: ConfigService<Env, true>,
  ) {
    this.allowedOrigins = corsOrigins({ CORS_ORIGINS: config.get('CORS_ORIGINS', { infer: true }) });
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(req.method)) return true;
    if (this.reflector.getAllAndOverride<boolean>(SKIP_CSRF_KEY, [context.getHandler(), context.getClass()])) return true;

    const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
    if (!cookies[ACCESS_COOKIE] && !cookies[REFRESH_COOKIE]) return true;

    const origin = req.headers.origin;
    if (origin && !this.allowedOrigins.includes(origin.replace(/\/$/, ''))) {
      throw new ForbiddenException('Request origin is not allowed');
    }

    const header = req.headers[CSRF_HEADER];
    const cookie = cookies[CSRF_COOKIE];
    if (typeof header !== 'string' || !cookie || !safeEqual(header, cookie)) {
      throw new ForbiddenException('Invalid or missing CSRF token');
    }
    return true;
  }
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
