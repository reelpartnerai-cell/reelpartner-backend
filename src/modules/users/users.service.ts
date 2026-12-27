import { ConflictException, Injectable } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { CreateAdminUserDto } from './dto/user.dto';
import { PasswordService } from './password.service';

const PUBLIC_FIELDS = { id: true, fullName: true, email: true, role: true, isActive: true, lastLoginAt: true, createdAt: true } as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
  ) {}

  findByEmail(email: string) {
    return this.prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  }

  findById(id: string) {
    return this.prisma.user.findUnique({ where: { id } });
  }

  list() {
    return this.prisma.user.findMany({ select: PUBLIC_FIELDS, orderBy: { fullName: 'asc' } });
  }

  async create(dto: CreateAdminUserDto) {
    const email = dto.email.trim().toLowerCase();
    if (await this.findByEmail(email)) throw new ConflictException('A user with this email already exists');
    return this.prisma.user.create({
      data: { fullName: dto.fullName.trim(), email, role: dto.role, passwordHash: await this.passwords.hash(dto.password) },
      select: PUBLIC_FIELDS,
    });
  }

  countSuperAdmins() {
    return this.prisma.user.count({ where: { role: UserRole.SUPER_ADMIN } });
  }
}
