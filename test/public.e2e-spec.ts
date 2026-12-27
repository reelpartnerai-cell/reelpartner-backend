import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createApp, loginAgent, MP4, newKey, PNG, prisma, resetDatabase, seedBasics, validEnquiry } from './helpers';

let app: NestExpressApplication;
let http: ReturnType<NestExpressApplication['getHttpServer']>;

const api = (path: string) => `/api/v1${path}`;
const waitFor = async <T>(fn: () => Promise<T | undefined | false>, ms = 4000): Promise<T> => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 100));
  }
};
const post = (body: unknown, key = newKey()) => request(http).post(api('/enquiries')).set('Idempotency-Key', key).send(body as object);
const fieldsOf = (res: request.Response) => (res.body.errors as { field: string }[]).map((e) => e.field);

beforeAll(async () => {
  await resetDatabase();
  await seedBasics();
  app = await createApp();
  http = app.getHttpServer();
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('health & public catalogue', () => {
  it('GET /health reports database up', async () => {
    const res = await request(http).get(api('/health')).expect(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'up' });
  });

  it('GET /packages returns only active packages, ordered, without internal ids', async () => {
    const res = await request(http).get(api('/packages')).expect(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.map((p: { slug: string }) => p.slug)).toEqual(['single-reel', 'three-reels']);
    expect(res.body.data[0]).toMatchObject({ price: 99, currency: 'USD', packageType: 'ONE_TIME' });
    expect(res.body.data[0].id).toBeUndefined();
  });

  it('GET /portfolio only exposes published items', async () => {
    const base = { description: 'd', industry: 'Retail', category: 'Product', thumbnailUrl: 'https://x.test/t.jpg', videoUrl: 'https://x.test/v.mp4' };
    await prisma.portfolio.createMany({
      data: [
        { ...base, title: 'Live', slug: 'live', isPublished: true },
        { ...base, title: 'Draft', slug: 'draft', isPublished: false },
      ],
    });
    const list = await request(http).get(api('/portfolio')).expect(200);
    expect(list.body.data.map((p: { slug: string }) => p.slug)).toEqual(['live']);
    expect(list.body.meta).toMatchObject({ page: 1, total: 1, totalPages: 1 });
    await request(http).get(api('/portfolio/live')).expect(200);
    await request(http).get(api('/portfolio/draft')).expect(404);
  });
});

describe('POST /enquiries', () => {
  it('creates an enquiry, returns only the reference number, writes outbox + history rows', async () => {
    const res = await post(validEnquiry({ packageSlug: 'single-reel' })).expect(201);
    expect(res.body).toEqual({ success: true, message: 'Enquiry submitted successfully', data: { referenceNumber: expect.stringMatching(/^RP-\d{4}-\d{6}$/) } });

    const row = await prisma.enquiry.findUniqueOrThrow({
      where: { referenceNumber: res.body.data.referenceNumber },
      include: { statusHistory: true, notifications: true, package: true },
    });
    expect(row.status).toBe('NEW');
    expect(row.package?.slug).toBe('single-reel');
    expect(row.statusHistory).toHaveLength(1);
    expect(row.notifications.map((n) => n.notificationType).sort()).toEqual(['ADMIN_NEW_ENQUIRY', 'CUSTOMER_CONFIRMATION']);

    // No email provider is configured: recorded honestly as SKIPPED, never SENT.
    const settled = await waitFor(async () => {
      const ns = await prisma.emailNotification.findMany({ where: { enquiryId: row.id } });
      return ns.every((n) => n.deliveryStatus !== 'PENDING') && ns;
    });
    expect(settled.every((n) => n.deliveryStatus === 'SKIPPED')).toBe(true);
  });

  it('is idempotent: the same key returns the same reference and creates one row', async () => {
    const key = newKey();
    const a = await post(validEnquiry({ customerEmail: 'dup@example.com' }), key).expect(201);
    const b = await post(validEnquiry({ customerEmail: 'dup@example.com' }), key).expect(201);
    expect(b.body.data.referenceNumber).toBe(a.body.data.referenceNumber);
    expect(await prisma.enquiry.count({ where: { customerEmail: 'dup@example.com' } })).toBe(1);
  });

  it('is idempotent under truly concurrent identical requests', async () => {
    const key = newKey();
    const results = await Promise.all(Array.from({ length: 6 }, () => post(validEnquiry({ customerEmail: 'race@example.com' }), key)));
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(new Set(results.map((r) => r.body.data.referenceNumber)).size).toBe(1);
    expect(await prisma.enquiry.count({ where: { customerEmail: 'race@example.com' } })).toBe(1);
  });

  it('generates unique, gap-free references under concurrent distinct submissions', async () => {
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => post(validEnquiry({ customerEmail: `c${i}@example.com` }))));
    expect(results.every((r) => r.status === 201)).toBe(true);
    const refs = results.map((r) => r.body.data.referenceNumber as string);
    expect(new Set(refs).size).toBe(12);
    const nums = refs.map((r) => Number(r.split('-')[2])).sort((a, b) => a - b);
    expect(nums[nums.length - 1] - nums[0]).toBe(11);
  });

  it('requires a valid Idempotency-Key', async () => {
    await request(http).post(api('/enquiries')).send(validEnquiry()).expect(400);
    await request(http).post(api('/enquiries')).set('Idempotency-Key', 'short').send(validEnquiry()).expect(400);
  });

  it('returns field-level validation errors in the standard error format', async () => {
    const res = await post(validEnquiry({ customerEmail: 'nope', consentGiven: false })).expect(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toBe('Validation failed');
    expect(res.body.errors).toEqual(
      expect.arrayContaining([{ field: 'customerEmail', message: 'Please enter a valid email address' }, expect.objectContaining({ field: 'consentGiven' })]),
    );
  });

  it('rejects unexpected fields (mass-assignment protection)', async () => {
    const res = await post(validEnquiry({ status: 'DELIVERED', assignedToId: 'x' })).expect(400);
    expect(fieldsOf(res)).toEqual(expect.arrayContaining(['status', 'assignedToId']));
  });

  it('enforces mode-specific requirements for each creation mode', async () => {
    const site = await post(validEnquiry({ creationMode: 'BUSINESS_WEBSITE', businessDescription: undefined })).expect(400);
    expect(fieldsOf(site)).toContain('businessWebsite');
    await post(validEnquiry({ creationMode: 'BUSINESS_WEBSITE', businessDescription: undefined, businessWebsite: 'https://acme.test' })).expect(201);

    const desc = await post(validEnquiry({ businessDescription: undefined })).expect(400);
    expect(fieldsOf(desc)).toContain('businessDescription');

    const ref = await post(validEnquiry({ creationMode: 'REFERENCE_REEL', businessDescription: undefined })).expect(400);
    expect(ref.body.message).toMatch(/reference reel/i);
    await post(validEnquiry({ creationMode: 'REFERENCE_REEL', businessDescription: undefined, referenceUrl: 'https://instagram.com/reel/abc' })).expect(201);
  });

  it('requires a WhatsApp number when WhatsApp is the preferred contact method', async () => {
    const res = await post(validEnquiry({ preferredContactMethod: 'WHATSAPP' })).expect(400);
    expect(fieldsOf(res)).toContain('whatsappNumber');
    await post(validEnquiry({ preferredContactMethod: 'WHATSAPP', whatsappNumber: '+92 300 1234567' })).expect(201);
  });

  it('rejects unknown or inactive packages', async () => {
    await post(validEnquiry({ packageSlug: 'does-not-exist' })).expect(400);
    await post(validEnquiry({ packageSlug: 'retired' })).expect(400);
  });
});

describe('uploads', () => {
  const sign = (body: Record<string, unknown>) => request(http).post(api('/uploads/signature')).send(body);
  const toPath = (url: string) => new URL(url).pathname + new URL(url).search;

  it('rejects disallowed types and oversized files before issuing a signature', async () => {
    await sign({ assetType: 'PRODUCT_IMAGE', fileName: 'x.svg', mimeType: 'image/svg+xml', fileSize: 100 }).expect(400);
    await sign({ assetType: 'PRODUCT_IMAGE', fileName: 'x.exe', mimeType: 'application/x-msdownload', fileSize: 100 }).expect(400);
    await sign({ assetType: 'BUSINESS_LOGO', fileName: 'big.png', mimeType: 'image/png', fileSize: 6 * 1024 * 1024 }).expect(400);
    await sign({ assetType: 'PRODUCT_IMAGE', fileName: 'v.mp4', mimeType: 'video/mp4', fileSize: 100 }).expect(400);
  });

  it('rejects files whose contents do not match the declared type, and refuses to reference them', async () => {
    const s = await sign({ assetType: 'PRODUCT_IMAGE', fileName: 'fake.png', mimeType: 'image/png', fileSize: 40 }).expect(200);
    const up = await request(http)
      .post(toPath(s.body.data.upload.url))
      .attach('file', Buffer.from('<?php echo 1; ?> this is definitely not a png'), { filename: 'fake.png', contentType: 'image/png' });
    expect(up.status).toBe(400);
    const res = await post(
      validEnquiry({
        uploadSessionToken: s.body.data.sessionToken,
        assetPermissionConfirmed: true,
        assets: [{ publicId: s.body.data.asset.publicId, fileName: 'fake.png', assetType: 'PRODUCT_IMAGE' }],
      }),
    );
    expect(res.status).toBe(400);
  });

  it('rejects tampered upload tokens and forged asset references', async () => {
    await request(http).post('/api/v1/uploads/local/not-a-real-token').attach('file', PNG, { filename: 'a.png', contentType: 'image/png' }).expect(401);
    const forged = await post(
      validEnquiry({ uploadSessionToken: 'garbage', assetPermissionConfirmed: true, assets: [{ publicId: 'enquiries/x/y', fileName: 'a.png', assetType: 'OTHER' }] }),
    );
    expect(forged.status).toBe(401);
  });

  it('full flow: authorise -> upload -> submit -> admin gets a temporary private URL', async () => {
    const s1 = await sign({ assetType: 'PRODUCT_IMAGE', fileName: 'product.png', mimeType: 'image/png', fileSize: PNG.length }).expect(200);
    await request(http).post(toPath(s1.body.data.upload.url)).attach('file', PNG, { filename: 'product.png', contentType: 'image/png' }).expect(201);
    const s2 = await sign({ sessionToken: s1.body.data.sessionToken, assetType: 'REFERENCE_VIDEO', fileName: 'ref.mp4', mimeType: 'video/mp4', fileSize: MP4.length }).expect(200);
    await request(http).post(toPath(s2.body.data.upload.url)).attach('file', MP4, { filename: 'ref.mp4', contentType: 'video/mp4' }).expect(201);

    const payload = () =>
      validEnquiry({
        creationMode: 'REFERENCE_REEL',
        businessDescription: undefined,
        customerEmail: 'files@example.com',
        assetPermissionConfirmed: true,
        uploadSessionToken: s1.body.data.sessionToken,
        assets: [
          { publicId: s1.body.data.asset.publicId, fileName: 'product.png', assetType: 'PRODUCT_IMAGE' },
          { publicId: s2.body.data.asset.publicId, fileName: 'ref.mp4', assetType: 'REFERENCE_VIDEO' },
        ],
      });

    await post({ ...payload(), assetPermissionConfirmed: false }).expect(400); // must confirm rights to the files

    const created = await post(payload()).expect(201);
    const enquiry = await prisma.enquiry.findUniqueOrThrow({ where: { referenceNumber: created.body.data.referenceNumber }, include: { assets: true } });
    expect(enquiry.assets).toHaveLength(2);
    expect(enquiry.assets.find((a) => a.assetType === 'PRODUCT_IMAGE')).toMatchObject({ mimeType: 'image/png', fileSize: PNG.length, storageProvider: 'local' });

    await post(payload()).expect(400); // the same files cannot be attached twice

    const asset = enquiry.assets.find((a) => a.assetType === 'PRODUCT_IMAGE')!;
    await request(http).get(api(`/admin/assets/${asset.id}/access-url`)).expect(401); // anonymous: no access

    const { agent } = await loginAgent(app, 'admin@test.dev');
    const access = await agent.get(api(`/admin/assets/${asset.id}/access-url`)).expect(200);
    const dl = await request(http)
      .get(toPath(access.body.data.url))
      .buffer(true)
      .parse((res, cb) => {
        const c: Buffer[] = [];
        res.on('data', (d: Buffer) => c.push(d));
        res.on('end', () => cb(null, Buffer.concat(c)));
      });
    expect(dl.status).toBe(200);
    expect(dl.headers['content-type']).toMatch(/image\/png/);
    expect(dl.headers['cache-control']).toMatch(/no-store/);
    expect(Buffer.compare(dl.body as Buffer, PNG)).toBe(0);
    await request(http).get('/api/v1/uploads/local/download?token=garbage').expect(401);
  });

  it('cleanup removes expired unclaimed uploads but keeps claimed and fresh ones', async () => {
    const { UploadsService } = await import('../src/modules/uploads/uploads.service');
    const svc = app.get(UploadsService);
    const mk = (publicId: string, over: object) =>
      prisma.pendingUpload.create({
        data: { sessionId: 'cleanup', publicId, storageProvider: 'local', resourceType: 'image', assetType: 'OTHER', mimeType: 'image/png', maxBytes: 10, expiresAt: new Date(Date.now() - 1000), ...over },
      });
    await mk('enquiries/cleanup/expired', {});
    await mk('enquiries/cleanup/fresh', { expiresAt: new Date(Date.now() + 3_600_000) });
    await mk('enquiries/cleanup/claimed', { claimedAt: new Date() });
    await svc.cleanupAbandonedUploads();
    const left = (await prisma.pendingUpload.findMany({ where: { sessionId: 'cleanup' } })).map((p) => p.publicId).sort();
    expect(left).toEqual(['enquiries/cleanup/claimed', 'enquiries/cleanup/fresh']);
  });
});

describe('contact', () => {
  it('accepts a contact message and validates input', async () => {
    await request(http).post(api('/contact')).send({ fullName: 'A', email: 'bad', subject: 'x', message: 'short' }).expect(400);
    const res = await request(http)
      .post(api('/contact'))
      .send({ fullName: 'Sam Contact', email: 'sam@example.com', subject: 'Book a call', message: 'I would like to book a meeting please.' })
      .expect(201);
    expect(res.body.success).toBe(true);
    expect(await prisma.contactMessage.count({ where: { email: 'sam@example.com' } })).toBe(1);
  });
});
