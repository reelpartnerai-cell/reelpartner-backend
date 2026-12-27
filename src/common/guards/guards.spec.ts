import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';
import { CsrfGuard } from './csrf.guard';
import { ROLES_KEY, SKIP_CSRF_KEY } from '../decorators';

const ctx = (req: Record<string, unknown>): ExecutionContext =>
  ({ switchToHttp: () => ({ getRequest: () => req }), getHandler: () => ({}), getClass: () => ({}) }) as unknown as ExecutionContext;

const reflectorWith = (meta: Record<string, unknown>) => ({ getAllAndOverride: (k: string) => meta[k] }) as unknown as Reflector;

describe('RolesGuard', () => {
  it('allows when no roles are required', () => {
    expect(new RolesGuard(reflectorWith({})).canActivate(ctx({ user: { role: 'ADMIN' } }))).toBe(true);
  });
  it('allows a user holding a required role', () => {
    expect(new RolesGuard(reflectorWith({ [ROLES_KEY]: ['SUPER_ADMIN'] })).canActivate(ctx({ user: { role: 'SUPER_ADMIN' } }))).toBe(true);
  });
  it('forbids a user without the role, and anonymous requests', () => {
    const guard = new RolesGuard(reflectorWith({ [ROLES_KEY]: ['SUPER_ADMIN'] }));
    expect(() => guard.canActivate(ctx({ user: { role: 'ADMIN' } }))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(ctx({}))).toThrow(ForbiddenException);
  });
});

describe('CsrfGuard', () => {
  const config = { get: () => 'http://localhost:3000, https://reelpartner.ai' } as unknown as ConfigService<never, true>;
  const guard = (meta: Record<string, unknown> = {}) => new CsrfGuard(reflectorWith(meta), config as never);
  const req = (over: Record<string, unknown>) => ({ method: 'POST', cookies: {}, headers: {}, ...over });

  it('ignores safe methods', () => {
    expect(guard().canActivate(ctx(req({ method: 'GET', cookies: { rp_access: 'x' } })))).toBe(true);
  });
  it('does not apply to requests without auth cookies (public forms)', () => {
    expect(guard().canActivate(ctx(req({})))).toBe(true);
  });
  it('requires a matching header for cookie-authenticated mutations', () => {
    const cookies = { rp_access: 'a', rp_csrf: 'token-123' };
    expect(guard().canActivate(ctx(req({ cookies, headers: { 'x-csrf-token': 'token-123' } })))).toBe(true);
    expect(() => guard().canActivate(ctx(req({ cookies })))).toThrow(ForbiddenException);
    expect(() => guard().canActivate(ctx(req({ cookies, headers: { 'x-csrf-token': 'token-124' } })))).toThrow(ForbiddenException);
    expect(() => guard().canActivate(ctx(req({ cookies: { rp_access: 'a' }, headers: { 'x-csrf-token': 'anything' } })))).toThrow(ForbiddenException);
  });
  it('rejects a foreign Origin even with a valid token, accepts allow-listed ones', () => {
    const cookies = { rp_refresh: 'a', rp_csrf: 't' };
    const h = (origin: string) => ({ 'x-csrf-token': 't', origin });
    expect(() => guard().canActivate(ctx(req({ cookies, headers: h('https://evil.example') })))).toThrow(ForbiddenException);
    expect(guard().canActivate(ctx(req({ cookies, headers: h('https://reelpartner.ai') })))).toBe(true);
  });
  it('honours @SkipCsrf()', () => {
    expect(guard({ [SKIP_CSRF_KEY]: true }).canActivate(ctx(req({ cookies: { rp_access: 'a' } })))).toBe(true);
  });
});
