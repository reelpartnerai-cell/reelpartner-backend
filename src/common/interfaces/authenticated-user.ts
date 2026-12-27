import { UserRole } from '@prisma/client';

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
}

export interface JwtPayload {
  sub: string;
  role: UserRole;
  email: string;
}
