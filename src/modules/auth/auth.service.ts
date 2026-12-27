import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { User } from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { parseDurationMs } from '../../common/utils/duration';
import { JwtPayload } from '../../common/interfaces/authenticated-user';
import { Env } from '../../config/env';
import { PrismaService } from '../../database/prisma.service';
import { PasswordService } from '../users/password.service';
import { UsersService } from '../users/users.service';

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  accessMaxAgeMs: number;
  refreshMaxAgeMs: number;
}

const REUSE_GRACE_MS = 10_000;
// Pre-computed hash so unknown-email logins cost the same as wrong-password logins (no user enumeration by timing).
let dummyHash: Promise<string> | undefined;

export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

@Injectable()
export class AuthService {
  private readonly accessMs: number;
  private readonly refreshMs: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
  ) {
    this.accessMs = parseDurationMs(config.get('JWT_ACCESS_EXPIRES_IN', { infer: true }));
    this.refreshMs = parseDurationMs(config.get('JWT_REFRESH_EXPIRES_IN', { infer: true }));
  }

  async login(email: string, password: string) {
    const user = await this.users.findByEmail(email);
    dummyHash ??= this.passwords.hash(randomBytes(16).toString('hex'));
    const ok = user ? await this.passwords.verify(user.passwordHash, password) : (await this.passwords.verify(await dummyHash, password), false);
    if (!user || !ok || !user.isActive) throw new UnauthorizedException('Invalid email or password');

    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const tokens = await this.issueTokens(user, randomUUID());
    return { user: this.profile(user), tokens };
  }

  /** Rotating refresh: each refresh token is single-use; replaying a used token revokes the whole session family. */
  async refresh(rawToken: string | undefined) {
    if (!rawToken) throw new UnauthorizedException('No refresh token');
    const session = await this.prisma.refreshSession.findUnique({ where: { tokenHash: sha256(rawToken) }, include: { user: true } });
    if (!session) throw new UnauthorizedException('Invalid refresh token');

    if (session.revokedAt) {
      const recentlyRotated = Date.now() - session.revokedAt.getTime() < REUSE_GRACE_MS;
      if (!recentlyRotated) {
        await this.prisma.refreshSession.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      throw new UnauthorizedException('Refresh token has been revoked');
    }
    if (session.expiresAt < new Date() || !session.user.isActive) throw new UnauthorizedException('Session expired');

    // Atomically claim the token: only one concurrent request can win.
    const claimed = await this.prisma.refreshSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (claimed.count === 0) throw new UnauthorizedException('Refresh token has been revoked');

    const tokens = await this.issueTokens(session.user, session.familyId);
    return { user: this.profile(session.user), tokens };
  }

  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    const session = await this.prisma.refreshSession.findUnique({ where: { tokenHash: sha256(rawToken) } });
    if (session) {
      await this.prisma.refreshSession.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
    }
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    const user = await this.users.findById(userId);
    if (!user || !(await this.passwords.verify(user.passwordHash, currentPassword))) {
      throw new BadRequestException('Current password is incorrect');
    }
    if (currentPassword === newPassword) throw new BadRequestException('New password must differ from the current password');
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await this.passwords.hash(newPassword) } }),
      // Sign out everywhere.
      this.prisma.refreshSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
  }

  profile(user: Pick<User, 'id' | 'fullName' | 'email' | 'role'>) {
    return { id: user.id, fullName: user.fullName, email: user.email, role: user.role };
  }

  private async issueTokens(user: User, familyId: string): Promise<IssuedTokens> {
    const payload: JwtPayload = { sub: user.id, role: user.role, email: user.email };
    const accessToken = await this.jwt.signAsync(payload, {
      secret: this.config.get('JWT_ACCESS_SECRET', { infer: true }),
      expiresIn: Math.floor(this.accessMs / 1000),
      algorithm: 'HS256',
    });
    // Opaque random refresh token; only its hash is stored.
    const refreshToken = randomBytes(48).toString('base64url');
    await this.prisma.refreshSession.create({
      data: { userId: user.id, tokenHash: sha256(refreshToken), familyId, expiresAt: new Date(Date.now() + this.refreshMs) },
    });
    // Opportunistic cleanup of long-dead sessions.
    void this.prisma.refreshSession.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 86_400_000) } } }).catch(() => undefined);
    return { accessToken, refreshToken, accessMaxAgeMs: this.accessMs, refreshMaxAgeMs: this.refreshMs };
  }
}
