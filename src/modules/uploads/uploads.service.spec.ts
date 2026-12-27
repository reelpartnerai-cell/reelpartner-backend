import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { UploadsService } from './uploads.service';

const config = { get: () => 'x'.repeat(40) } as unknown as ConfigService<never, true>;

function setup() {
  const pending: any[] = [];
  const prisma: any = {
    pendingUpload: {
      count: jest.fn(async ({ where }) => pending.filter((p) => p.sessionId === where.sessionId).length),
      create: jest.fn(async ({ data }) => (pending.push({ id: `p${pending.length}`, claimedAt: null, ...data }), data)),
      findMany: jest.fn(async ({ where }) => pending.filter((p) => p.sessionId === where.sessionId && where.publicId.in.includes(p.publicId))),
    },
  };
  const storage: any = {
    name: 'local',
    createUploadAuthorization: jest.fn(async () => ({ provider: 'local', url: 'http://x/up', method: 'POST', fileField: 'file', fields: {}, expiresAt: '' })),
    getMetadata: jest.fn(async () => ({ bytes: 100 })),
    delete: jest.fn().mockResolvedValue(undefined),
  };
  return { svc: new UploadsService(prisma, new JwtService({}), storage, config as never), prisma, storage, pending };
}

const req = (over: object = {}) => ({ assetType: 'PRODUCT_IMAGE' as const, fileName: 'a.png', mimeType: 'image/png', fileSize: 1000, ...over });

describe('UploadsService.createEnquirySignature', () => {
  it.each([
    ['svg', { mimeType: 'image/svg+xml' }],
    ['executable', { mimeType: 'application/x-msdownload' }],
    ['video as image', { mimeType: 'video/mp4' }],
    ['oversized logo', { assetType: 'BUSINESS_LOGO', fileSize: 6 * 1024 * 1024 }],
  ])('rejects %s', async (_n, over) => {
    const { svc, storage } = setup();
    await expect(svc.createEnquirySignature(req(over))).rejects.toThrow(BadRequestException);
    expect(storage.createUploadAuthorization).not.toHaveBeenCalled();
  });

  it('issues a session and an unguessable, session-scoped storage key', async () => {
    const { svc, pending } = setup();
    const a = await svc.createEnquirySignature(req());
    const b = await svc.createEnquirySignature(req({ sessionToken: a.sessionToken }));
    expect(b.sessionToken).toBe(a.sessionToken);
    expect(a.asset.publicId).toMatch(/^enquiries\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/);
    expect(pending[0].sessionId).toBe(pending[1].sessionId);
    expect(a.asset.publicId).not.toBe(b.asset.publicId);
  });

  it('caps the number of files per session', async () => {
    const { svc } = setup();
    const first = await svc.createEnquirySignature(req());
    for (let i = 1; i < 10; i++) await svc.createEnquirySignature(req({ sessionToken: first.sessionToken }));
    await expect(svc.createEnquirySignature(req({ sessionToken: first.sessionToken }))).rejects.toThrow(/up to 10 files/);
  });

  it('rejects forged session tokens', async () => {
    const { svc } = setup();
    await expect(svc.createEnquirySignature(req({ sessionToken: 'forged.token.value' }))).rejects.toThrow(UnauthorizedException);
  });

  it('PDF guidelines are stored as raw resources with an extension', async () => {
    const { svc } = setup();
    const r = await svc.createEnquirySignature(req({ assetType: 'BRAND_GUIDELINE', mimeType: 'application/pdf', fileName: 'brand.pdf' }));
    expect(r.asset.publicId.endsWith('.pdf')).toBe(true);
  });
});

describe('UploadsService.validateDeclaredAssets', () => {
  it('accepts uploads that exist in storage and belong to the session; reads size from storage, not the client', async () => {
    const { svc } = setup();
    const s = await svc.createEnquirySignature(req());
    const out = await svc.validateDeclaredAssets(s.sessionToken, [{ publicId: s.asset.publicId, fileName: 'a.png', assetType: 'PRODUCT_IMAGE' }]);
    expect(out).toEqual([expect.objectContaining({ fileSize: 100, mimeType: 'image/png', storageProvider: 'local' })]);
  });

  it('rejects files from another session, with wrong type, missing in storage, already claimed or duplicated', async () => {
    const { svc, storage, pending } = setup();
    const mine = await svc.createEnquirySignature(req());
    const other = await svc.createEnquirySignature(req());
    const decl = (s: typeof mine, over = {}) => ({ publicId: s.asset.publicId, fileName: 'a.png', assetType: 'PRODUCT_IMAGE' as const, ...over });

    await expect(svc.validateDeclaredAssets(mine.sessionToken, [decl(other)])).rejects.toThrow(/not authorised/);
    await expect(svc.validateDeclaredAssets(mine.sessionToken, [decl(mine, { assetType: 'BUSINESS_LOGO' })])).rejects.toThrow(/not authorised/);
    await expect(svc.validateDeclaredAssets(mine.sessionToken, [decl(mine), decl(mine)])).rejects.toThrow(/Duplicate/);

    storage.getMetadata.mockResolvedValueOnce(null);
    await expect(svc.validateDeclaredAssets(mine.sessionToken, [decl(mine)])).rejects.toThrow(/not uploaded/);

    storage.getMetadata.mockResolvedValueOnce({ bytes: 999_999_999 });
    await expect(svc.validateDeclaredAssets(mine.sessionToken, [decl(mine)])).rejects.toThrow(/larger than allowed/);
    expect(storage.delete).toHaveBeenCalled();

    pending[0].claimedAt = new Date();
    await expect(svc.validateDeclaredAssets(mine.sessionToken, [decl(mine)])).rejects.toThrow(/already been submitted/);
  });

  it('requires a session token when files are declared, and passes through when there are none', async () => {
    const { svc } = setup();
    await expect(svc.validateDeclaredAssets(undefined, [{ publicId: 'x', fileName: 'a', assetType: 'OTHER' }])).rejects.toThrow(BadRequestException);
    await expect(svc.validateDeclaredAssets(undefined, [])).resolves.toEqual([]);
  });
});
