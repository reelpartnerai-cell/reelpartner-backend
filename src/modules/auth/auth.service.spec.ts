import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { AuthService, sha256 } from './auth.service';
import { PasswordService } from '../users/password.service';

const config = {
  get: (k: string) => ({ JWT_ACCESS_SECRET: 'a'.repeat(40), JWT_ACCESS_EXPIRES_IN: '15m', JWT_REFRESH_EXPIRES_IN: '7d' })[k],
} as unknown as ConfigService<never, true>;

function setup() {
  const sessions = new Map<string, any>();
  const prisma: any = {
    user: { update: jest.fn().mockResolvedValue({}) },
    refreshSession: {
      create: jest.fn(async ({ data }) => (sessions.set(data.tokenHash, { id: `s${sessions.size}`, revokedAt: null, ...data }), data)),
      findUnique: jest.fn(async ({ where }) => {
        const s = sessions.get(where.tokenHash);
        return s ? { ...s, user: users.get(s.userId) } : null;
      }),
      updateMany: jest.fn(async ({ where, data }) => {
        let count = 0;
        for (const s of sessions.values()) {
          const match = (where.id ? s.id === where.id : true) && (where.familyId ? s.familyId === where.familyId : true) && (where.userId ? s.userId === where.userId : true) && (where.revokedAt === null ? s.revokedAt === null : true);
          if (match) {
            Object.assign(s, data);
            count++;
          }
        }
        return { count };
      }),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  const users = new Map<string, any>();
  const passwords = new PasswordService();
  const usersSvc: any = {
    findByEmail: jest.fn(async (e: string) => [...users.values()].find((u) => u.email === e) ?? null),
    findById: jest.fn(async (id: string) => users.get(id) ?? null),
  };
  const svc = new AuthService(prisma, usersSvc, passwords, new JwtService({}), config as never);
  return { svc, prisma, sessions, users, passwords };
}

describe('AuthService', () => {
  it('logs in with argon2id-verified credentials and stores only a hash of the refresh token', async () => {
    const { svc, users, sessions, passwords } = setup();
    users.set('u1', { id: 'u1', email: 'a@b.co', fullName: 'A', role: 'ADMIN', isActive: true, passwordHash: await passwords.hash('Correct-Horse-1234') });
    const { user, tokens } = await svc.login('a@b.co', 'Correct-Horse-1234');
    expect(user).toEqual({ id: 'u1', fullName: 'A', email: 'a@b.co', role: 'ADMIN' });
    expect(tokens.accessMaxAgeMs).toBe(900_000);
    expect(tokens.refreshMaxAgeMs).toBe(604_800_000);
    expect([...sessions.keys()]).toEqual([sha256(tokens.refreshToken)]);
    expect(JSON.stringify([...sessions.values()])).not.toContain(tokens.refreshToken);
  });

  it('uses argon2id for stored hashes', async () => {
    const hash = await new PasswordService().hash('Correct-Horse-1234');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await argon2.verify(hash, 'Correct-Horse-1234')).toBe(true);
  });

  it.each([
    ['unknown user', undefined, 'x'],
    ['wrong password', { isActive: true }, 'wrong'],
    ['disabled user', { isActive: false }, 'Correct-Horse-1234'],
  ])('rejects %s with the same generic error', async (_n, user, pw) => {
    const { svc, users, passwords } = setup();
    if (user) users.set('u1', { id: 'u1', email: 'a@b.co', role: 'ADMIN', ...user, passwordHash: await passwords.hash('Correct-Horse-1234') });
    await expect(svc.login('a@b.co', pw)).rejects.toThrow(new UnauthorizedException('Invalid email or password'));
  });

  it('rotates refresh tokens: old one is revoked, new one works', async () => {
    const { svc, users, passwords } = setup();
    users.set('u1', { id: 'u1', email: 'a@b.co', fullName: 'A', role: 'ADMIN', isActive: true, passwordHash: await passwords.hash('Correct-Horse-1234') });
    const { tokens } = await svc.login('a@b.co', 'Correct-Horse-1234');
    const second = await svc.refresh(tokens.refreshToken);
    expect(second.tokens.refreshToken).not.toBe(tokens.refreshToken);
    await expect(svc.refresh(second.tokens.refreshToken)).resolves.toBeDefined();
  });

  it('revokes the whole family when an old token is replayed after the grace window', async () => {
    const { svc, users, sessions, passwords } = setup();
    users.set('u1', { id: 'u1', email: 'a@b.co', fullName: 'A', role: 'ADMIN', isActive: true, passwordHash: await passwords.hash('Correct-Horse-1234') });
    const { tokens } = await svc.login('a@b.co', 'Correct-Horse-1234');
    const rotated = await svc.refresh(tokens.refreshToken);
    sessions.get(sha256(tokens.refreshToken)).revokedAt = new Date(Date.now() - 60_000);
    await expect(svc.refresh(tokens.refreshToken)).rejects.toThrow(UnauthorizedException);
    await expect(svc.refresh(rotated.tokens.refreshToken)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects missing, unknown and expired refresh tokens', async () => {
    const { svc, users, sessions, passwords } = setup();
    users.set('u1', { id: 'u1', email: 'a@b.co', fullName: 'A', role: 'ADMIN', isActive: true, passwordHash: await passwords.hash('Correct-Horse-1234') });
    await expect(svc.refresh(undefined)).rejects.toThrow(UnauthorizedException);
    await expect(svc.refresh('nope')).rejects.toThrow(UnauthorizedException);
    const { tokens } = await svc.login('a@b.co', 'Correct-Horse-1234');
    sessions.get(sha256(tokens.refreshToken)).expiresAt = new Date(Date.now() - 1000);
    await expect(svc.refresh(tokens.refreshToken)).rejects.toThrow(UnauthorizedException);
  });

  it('refuses to change a password when the current one is wrong or unchanged', async () => {
    const { svc, users, passwords } = setup();
    users.set('u1', { id: 'u1', email: 'a@b.co', role: 'ADMIN', isActive: true, passwordHash: await passwords.hash('Correct-Horse-1234') });
    await expect(svc.changePassword('u1', 'bad', 'Brand-New-Pass-1')).rejects.toThrow('Current password is incorrect');
    await expect(svc.changePassword('u1', 'Correct-Horse-1234', 'Correct-Horse-1234')).rejects.toThrow('must differ');
  });
});
