import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createApp, loginAgent, newKey, prisma, resetDatabase, seedBasics, validEnquiry } from './helpers';

let app: NestExpressApplication;
let http: ReturnType<NestExpressApplication['getHttpServer']>;
const api = (path: string) => `/api/v1${path}`;
const submit = (over: Record<string, unknown> = {}) => request(http).post(api('/enquiries')).set('Idempotency-Key', newKey()).send(validEnquiry(over)).expect(201);

beforeAll(async () => {
  await resetDatabase();
  await seedBasics();
  app = await createApp();
  http = app.getHttpServer();
  // A varied data set for list/filter tests.
  await submit({ customerEmail: 'jane@example.com', packageSlug: 'single-reel' });
  await submit({ customerEmail: 'dup@example.com', country: 'Pakistan', industry: 'Retail' });
  await submit({ customerEmail: 'race@example.com', creationMode: 'BUSINESS_WEBSITE', businessDescription: undefined, businessWebsite: 'https://acme.test' });
  for (let i = 0; i < 4; i++) await submit({ customerEmail: `bulk${i}@example.com` });
  await request(http).post(api('/contact')).send({ fullName: 'Sam Contact', email: 'sam@example.com', subject: 'Book a call', message: 'I would like to book a meeting please.' }).expect(201);
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('authentication', () => {
  it('rejects bad credentials and disabled accounts with a generic message', async () => {
    const bad = await request(http).post(api('/auth/login')).send({ email: 'admin@test.dev', password: 'wrong-password-123' }).expect(401);
    const unknown = await request(http).post(api('/auth/login')).send({ email: 'nobody@test.dev', password: 'wrong-password-123' }).expect(401);
    expect(bad.body.message).toBe(unknown.body.message);
    await request(http).post(api('/auth/login')).send({ email: 'off@test.dev', password: 'Admin-Password-123' }).expect(401);
  });

  it('sets HTTP-only cookies, never returns tokens in the body, and /me works', async () => {
    const { agent, res, cookies } = await loginAgent(app, 'admin@test.dev');
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/eyJ/);
    expect(cookies.find((c) => c.startsWith('rp_access='))).toMatch(/HttpOnly/i);
    const refresh = cookies.find((c) => c.startsWith('rp_refresh='))!;
    expect(refresh).toMatch(/HttpOnly/i);
    expect(refresh).toMatch(/Path=\/api\/v1\/auth/i);
    expect(cookies.find((c) => c.startsWith('rp_csrf='))).not.toMatch(/HttpOnly/i);
    const me = await agent.get(api('/auth/me')).expect(200);
    expect(me.body.data.user).toMatchObject({ email: 'admin@test.dev', role: 'ADMIN' });
    expect(me.body.data.user.passwordHash).toBeUndefined();
    const stored = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@test.dev' } });
    expect(stored.passwordHash.startsWith('$argon2id$')).toBe(true);
  });

  it('requires authentication for every admin route', async () => {
    for (const p of ['/admin/dashboard', '/admin/enquiries', '/admin/packages', '/admin/portfolio', '/admin/contact-messages', '/admin/users', '/auth/me']) {
      await request(http).get(api(p)).expect(401);
    }
  });

  it('rejects forged or tampered access tokens', async () => {
    await request(http).get(api('/auth/me')).set('Authorization', 'Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.').expect(401);
    await request(http).get(api('/auth/me')).set('Cookie', 'rp_access=abc.def.ghi').expect(401);
  });

  it('rotates refresh tokens, and replaying a used token revokes the whole family', async () => {
    const { cookies, csrf } = await loginAgent(app, 'admin@test.dev');
    const refreshCookie = cookies.find((c) => c.startsWith('rp_refresh='))!.split(';')[0];
    const refresh = (rt: string) => request(http).post(api('/auth/refresh')).set('Cookie', [rt, `rp_csrf=${csrf}`]).set('X-CSRF-Token', csrf);
    await request(http).post(api('/auth/refresh')).set('Cookie', refreshCookie).expect(403); // CSRF applies to refresh too
    const r1 = await refresh(refreshCookie).expect(200);
    const newRefresh = ([] as string[]).concat(r1.headers['set-cookie']).find((c) => c.startsWith('rp_refresh='))!.split(';')[0];
    expect(newRefresh).not.toBe(refreshCookie);

    await prisma.refreshSession.updateMany({ where: { revokedAt: { not: null } }, data: { revokedAt: new Date(Date.now() - 60_000) } }); // outside the grace window
    await refresh(refreshCookie).expect(401);
    await refresh(newRefresh).expect(401); // family revoked
  });

  it('logout revokes the session', async () => {
    const { agent, csrf, cookies } = await loginAgent(app, 'admin@test.dev');
    await agent.post(api('/auth/logout')).set('X-CSRF-Token', csrf).expect(200);
    const refreshCookie = cookies.find((c) => c.startsWith('rp_refresh='))!.split(';')[0];
    await request(http).post(api('/auth/refresh')).set('Cookie', [refreshCookie, `rp_csrf=${csrf}`]).set('X-CSRF-Token', csrf).expect(401);
    await agent.get(api('/auth/me')).expect(401);
  });

  it('enforces CSRF + origin checks on cookie-authenticated mutations', async () => {
    const { agent, csrf } = await loginAgent(app, 'admin@test.dev');
    const enquiry = await prisma.enquiry.findFirstOrThrow({ where: { customerEmail: 'bulk3@example.com' } });
    const url = api(`/admin/enquiries/${enquiry.id}/status`);
    await agent.patch(url).send({ status: 'CONTACTED' }).expect(403);
    await agent.patch(url).set('X-CSRF-Token', 'wrong').send({ status: 'CONTACTED' }).expect(403);
    await agent.patch(url).set('Origin', 'https://evil.example').set('X-CSRF-Token', csrf).send({ status: 'CONTACTED' }).expect(403);
    await agent.patch(url).set('Origin', 'http://localhost:3000').set('X-CSRF-Token', csrf).send({ status: 'CONTACTED' }).expect(200);
  });

  it('change-password validates policy, signs out everywhere and accepts the new password', async () => {
    const { agent, csrf } = await loginAgent(app, 'admin@test.dev');
    const change = (cur: string, next: string) => agent.patch(api('/auth/change-password')).set('X-CSRF-Token', csrf).send({ currentPassword: cur, newPassword: next });
    await change('nope', 'New-Password-1234').expect(400);
    await change('Admin-Password-123', 'weak').expect(400);
    await change('Admin-Password-123', 'New-Password-1234').expect(200);
    await agent.get(api('/auth/me')).expect(401);
    expect((await loginAgent(app, 'admin@test.dev', 'Admin-Password-123')).res.status).toBe(401);
    const again = await loginAgent(app, 'admin@test.dev', 'New-Password-1234');
    expect(again.res.status).toBe(200);
    await again.agent.patch(api('/auth/change-password')).set('X-CSRF-Token', again.csrf).send({ currentPassword: 'New-Password-1234', newPassword: 'Admin-Password-123' }).expect(200);
  });
});

describe('role-based access', () => {
  it('ADMIN cannot create packages/users or delete portfolio, but can edit packages', async () => {
    const { agent, csrf } = await loginAgent(app, 'admin@test.dev');
    const pkg = { name: 'Custom', description: 'd', price: 500, packageType: 'CUSTOM', numberOfVideos: 0, features: ['x'] };
    await agent.post(api('/admin/packages')).set('X-CSRF-Token', csrf).send(pkg).expect(403);
    await agent.post(api('/admin/users')).set('X-CSRF-Token', csrf).send({ fullName: 'New Admin', email: 'new@test.dev', password: 'Another-Password-123', role: 'ADMIN' }).expect(403);
    const item = await prisma.portfolio.create({ data: { title: 'T1', slug: 't1', description: 'd', industry: 'x', category: 'y', thumbnailUrl: 'https://x.test/t.jpg', videoUrl: 'https://x.test/v.mp4' } });
    await agent.delete(api(`/admin/portfolio/${item.id}`)).set('X-CSRF-Token', csrf).expect(403);
    await agent.get(api('/admin/enquiries')).expect(200);
    const pk = await prisma.package.findFirstOrThrow({ where: { slug: 'single-reel' } });
    const upd = await agent.patch(api(`/admin/packages/${pk.id}`)).set('X-CSRF-Token', csrf).send({ price: 109.5, isRecommended: true }).expect(200);
    expect(upd.body.data).toMatchObject({ price: 109.5, isRecommended: true });
    await agent.patch(api(`/admin/packages/${pk.id}`)).set('X-CSRF-Token', csrf).send({ price: 99, isRecommended: false }).expect(200);
    await agent.patch(api(`/admin/packages/${pk.id}`)).set('X-CSRF-Token', csrf).send({ price: -5 }).expect(400);
  });

  it('SUPER_ADMIN can create packages, users and delete portfolio items', async () => {
    const { agent, csrf } = await loginAgent(app, 'super@test.dev');
    const body = { name: 'Custom Plan', description: 'd', price: 500, packageType: 'CUSTOM', numberOfVideos: 0, features: ['x'] };
    const created = await agent.post(api('/admin/packages')).set('X-CSRF-Token', csrf).send(body).expect(201);
    expect(created.body.data.slug).toBe('custom-plan');
    await agent.post(api('/admin/packages')).set('X-CSRF-Token', csrf).send(body).expect(409);
    await agent.post(api('/admin/users')).set('X-CSRF-Token', csrf).send({ fullName: 'New Admin', email: 'new@test.dev', password: 'Another-Password-123', role: 'ADMIN' }).expect(201);
    await agent.post(api('/admin/users')).set('X-CSRF-Token', csrf).send({ fullName: 'Weak', email: 'weak@test.dev', password: 'short', role: 'ADMIN' }).expect(400);
    const item = await prisma.portfolio.findFirstOrThrow({ where: { slug: 't1' } });
    await agent.delete(api(`/admin/portfolio/${item.id}`)).set('X-CSRF-Token', csrf).expect(200);
    const users = await agent.get(api('/admin/users')).expect(200);
    expect(JSON.stringify(users.body)).not.toMatch(/passwordHash|argon2/);
  });
});

describe('admin enquiry management', () => {
  it('dashboard shows real database counts', async () => {
    const { agent } = await loginAgent(app, 'admin@test.dev');
    const res = await agent.get(api('/admin/dashboard')).expect(200);
    expect(res.body.data.totalEnquiries).toBe(await prisma.enquiry.count());
    expect(res.body.data.newEnquiries).toBe(await prisma.enquiry.count({ where: { status: 'NEW' } }));
    expect(res.body.data.contacted).toBe(await prisma.enquiry.count({ where: { status: 'CONTACTED' } }));
    expect(res.body.data.unreadContactMessages).toBe(1);
  });

  it('lists with pagination, search and every supported filter', async () => {
    const { agent } = await loginAgent(app, 'admin@test.dev');
    const get = (qs: string) => agent.get(api(`/admin/enquiries${qs}`)).expect(200);
    const page = await get('?page=1&limit=5');
    expect(page.body.data).toHaveLength(5);
    expect(page.body.meta).toMatchObject({ page: 1, limit: 5, total: 7, totalPages: 2 });
    expect((await get('?page=2&limit=5')).body.data).toHaveLength(2);

    const bySearch = await get('?q=dup@example.com');
    expect(bySearch.body.data).toHaveLength(1);
    const ref = bySearch.body.data[0].referenceNumber as string;
    expect((await get(`?referenceNumber=${ref}`)).body.data).toHaveLength(1);
    expect((await get('?customerEmail=race@')).body.data).toHaveLength(1);
    expect((await get('?customerName=jane')).body.meta.total).toBe(7);
    expect((await get('?country=pakistan')).body.meta.total).toBe(1);
    expect((await get('?industry=retail')).body.meta.total).toBe(1);
    expect((await get('?creationMode=BUSINESS_WEBSITE')).body.meta.total).toBe(1);
    expect((await get('?status=DELIVERED')).body.meta.total).toBe(0);
    const pk = await prisma.package.findFirstOrThrow({ where: { slug: 'single-reel' } });
    expect((await get(`?packageId=${pk.id}`)).body.meta.total).toBe(1);
    const today = new Date().toISOString().slice(0, 10);
    expect((await get(`?dateFrom=${today}&dateTo=${today}`)).body.meta.total).toBe(7);
    expect((await get('?dateTo=2000-01-01')).body.meta.total).toBe(0);
    await agent.get(api('/admin/enquiries?limit=1000')).expect(400);
    await agent.get(api('/admin/enquiries?status=BOGUS')).expect(400);
  });

  it('updates status with history, supports notes and assignment, and validates ids', async () => {
    const { agent, csrf } = await loginAgent(app, 'admin@test.dev');
    const e = await prisma.enquiry.findFirstOrThrow({ where: { customerEmail: 'jane@example.com' } });
    const h = (r: request.Test) => r.set('X-CSRF-Token', csrf);
    await h(agent.patch(api(`/admin/enquiries/${e.id}/status`))).send({ status: 'NOT_A_STATUS' }).expect(400);
    await h(agent.patch(api(`/admin/enquiries/${e.id}/status`))).send({ status: 'QUALIFIED' }).expect(200);
    await h(agent.patch(api(`/admin/enquiries/${e.id}/status`))).send({ status: 'QUALIFIED' }).expect(400);
    const hist = await agent.get(api(`/admin/enquiries/${e.id}/history`)).expect(200);
    expect(hist.body.data).toHaveLength(2);
    expect(hist.body.data[0]).toMatchObject({ previousStatus: 'NEW', newStatus: 'QUALIFIED', changedBy: { fullName: 'Plain Admin' } });

    const note = await h(agent.post(api(`/admin/enquiries/${e.id}/notes`))).send({ content: 'Called customer, wants 3 reels.' }).expect(201);
    expect(note.body.data.admin.fullName).toBe('Plain Admin');
    expect((await agent.get(api(`/admin/enquiries/${e.id}/notes`))).body.data).toHaveLength(1);
    await h(agent.post(api(`/admin/enquiries/${e.id}/notes`))).send({ content: '   ' }).expect(400);

    const sup = await prisma.user.findFirstOrThrow({ where: { role: 'SUPER_ADMIN' } });
    await h(agent.patch(api(`/admin/enquiries/${e.id}/assign`))).send({ assignedToId: sup.id }).expect(200);
    const off = await prisma.user.findFirstOrThrow({ where: { isActive: false } });
    await h(agent.patch(api(`/admin/enquiries/${e.id}/assign`))).send({ assignedToId: off.id }).expect(400);
    const detail = await agent.get(api(`/admin/enquiries/${e.id}`)).expect(200);
    expect(detail.body.data).toMatchObject({ status: 'QUALIFIED', assignedTo: { fullName: 'Super Admin' }, package: { slug: 'single-reel', price: 99 } });
    expect((await agent.get(api('/admin/enquiries?assignedToId=' + sup.id))).body.meta.total).toBe(1);
    await agent.get(api('/admin/enquiries/not-a-uuid')).expect(400);
    await agent.get(api('/admin/enquiries/00000000-0000-4000-8000-000000000000')).expect(404);
  });

  it('manages contact messages and portfolio items', async () => {
    const { agent, csrf } = await loginAgent(app, 'admin@test.dev');
    const msgs = await agent.get(api('/admin/contact-messages')).expect(200);
    await agent.patch(api(`/admin/contact-messages/${msgs.body.data[0].id}`)).set('X-CSRF-Token', csrf).send({ status: 'READ' }).expect(200);

    const created = await agent
      .post(api('/admin/portfolio'))
      .set('X-CSRF-Token', csrf)
      .send({
        title: 'Concept Reel', description: 'A concept', industry: 'Retail', category: 'Product', thumbnailUrl: 'https://cdn.test/t.jpg',
        videoUrl: 'https://cdn.test/v.mp4', isConcept: true, isPublished: true, displayOrder: 5,
      })
      .expect(201);
    expect(created.body.data.slug).toBe('concept-reel');
    await request(http).get(api('/portfolio/concept-reel')).expect(200);
    await agent.patch(api(`/admin/portfolio/${created.body.data.id}`)).set('X-CSRF-Token', csrf).send({ isPublished: false }).expect(200);
    await request(http).get(api('/portfolio/concept-reel')).expect(404);
    await agent.post(api('/admin/portfolio')).set('X-CSRF-Token', csrf).send({ title: 'Bad', description: 'd', industry: 'x', category: 'y', thumbnailUrl: 'javascript:alert(1)', videoUrl: 'https://cdn.test/v.mp4' }).expect(400);
  });

  it('issues portfolio upload authorisations to admins only', async () => {
    await request(http).post(api('/admin/uploads/signature')).send({ kind: 'thumbnail', mimeType: 'image/png', fileSize: 100 }).expect(401);
    const { agent, csrf } = await loginAgent(app, 'admin@test.dev');
    const res = await agent.post(api('/admin/uploads/signature')).set('X-CSRF-Token', csrf).send({ kind: 'thumbnail', mimeType: 'image/png', fileSize: 100 }).expect(200);
    expect(res.body.data.finalUrl).toMatch(/\/media\/public\/portfolio\/.+\.png$/);
    await agent.post(api('/admin/uploads/signature')).set('X-CSRF-Token', csrf).send({ kind: 'thumbnail', mimeType: 'video/mp4', fileSize: 100 }).expect(400);
  });
});

describe('security headers & error hygiene', () => {
  it('sets security headers and hides framework details', async () => {
    const res = await request(http).get(api('/health')).expect(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toBeDefined();
  });

  it('only allows configured CORS origins', async () => {
    const ok = await request(http).options(api('/enquiries')).set('Origin', 'http://localhost:3000').set('Access-Control-Request-Method', 'POST');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    const bad = await request(http).options(api('/enquiries')).set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'POST');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('returns a clean 404 envelope and rejects oversized bodies', async () => {
    const nf = await request(http).get(api('/nothing-here')).expect(404);
    expect(nf.body).toMatchObject({ success: false });
    const big = await request(http).post(api('/contact')).send({ message: 'x'.repeat(2 * 1024 * 1024) });
    expect(big.status).toBe(413);
    expect(big.body.success).toBe(false);
  });
});

describe('rate limiting', () => {
  afterAll(() => {
    process.env.THROTTLE_DISABLED = 'true';
  });

  it('throttles repeated login attempts', async () => {
    process.env.THROTTLE_DISABLED = 'false';
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) statuses.push((await request(http).post(api('/auth/login')).send({ email: 'brute@test.dev', password: 'wrong-password-1' })).status);
    expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(5)).toEqual([429, 429]);
  });
});
