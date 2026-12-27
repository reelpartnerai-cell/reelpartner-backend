import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';

export const prisma = new PrismaClient();

export async function createApp(): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  configureApp(app);
  await app.init();
  return app;
}

export async function resetDatabase(): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE "EmailNotification","EnquiryNote","EnquiryStatusHistory","EnquiryAsset","PendingUpload","Enquiry","ContactMessage","Portfolio","Package","RefreshSession","User","ReferenceCounter" RESTART IDENTITY CASCADE',
  );
}

export const PASSWORD = 'Admin-Password-123';

export async function seedBasics() {
  const hash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  const superAdmin = await prisma.user.create({ data: { email: 'super@test.dev', fullName: 'Super Admin', role: 'SUPER_ADMIN', passwordHash: hash } });
  const admin = await prisma.user.create({ data: { email: 'admin@test.dev', fullName: 'Plain Admin', role: 'ADMIN', passwordHash: hash } });
  await prisma.user.create({ data: { email: 'off@test.dev', fullName: 'Disabled', role: 'ADMIN', isActive: false, passwordHash: hash } });
  await prisma.package.create({
    data: { name: 'Single Reel', slug: 'single-reel', description: 'One reel', price: 99, packageType: 'ONE_TIME', numberOfVideos: 1, features: ['a'], displayOrder: 1 },
  });
  await prisma.package.create({
    data: { name: 'Three Reels', slug: 'three-reels', description: 'Three', price: 249, packageType: 'ONE_TIME', numberOfVideos: 3, features: ['a'], displayOrder: 2, isRecommended: true },
  });
  await prisma.package.create({
    data: { name: 'Retired', slug: 'retired', description: 'Old', price: 10, packageType: 'ONE_TIME', numberOfVideos: 1, features: [], isActive: false },
  });
  return { superAdmin, admin };
}

/** Logs in and returns a cookie-keeping agent plus the CSRF token to echo on mutating requests. */
export async function loginAgent(app: NestExpressApplication, email: string, password = PASSWORD) {
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post('/api/v1/auth/login').send({ email, password });
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const csrf = cookies.find((c) => c.startsWith('rp_csrf='))?.split(';')[0].split('=')[1] ?? '';
  return { agent, csrf, res, cookies };
}

export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
export const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(64, 2)]);

let n = 0;
export const newKey = () => `test-key-${Date.now()}-${++n}-abcdefgh`;

export const validEnquiry = (over: Record<string, unknown> = {}) => ({
  creationMode: 'BUSINESS_DESCRIPTION',
  businessName: 'Acme Coffee',
  businessDescription: 'We roast single-origin coffee and sell it online to home brewers.',
  industry: 'Food & Beverage',
  customerName: 'Jane Customer',
  customerEmail: 'jane@example.com',
  country: 'United States',
  preferredContactMethod: 'EMAIL',
  consentGiven: true,
  ...over,
});
