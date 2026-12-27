import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { EnquiriesService } from './enquiries.service';
import { CreateEnquiryDto } from './dto/enquiry.dto';

const dto = (over: Partial<CreateEnquiryDto> = {}) =>
  ({
    creationMode: 'BUSINESS_DESCRIPTION', businessName: 'Acme', businessDescription: 'A long enough description of the business.',
    industry: 'Food', customerName: 'Jane', customerEmail: 'jane@example.com', country: 'US',
    preferredContactMethod: 'EMAIL', consentGiven: true, ...over,
  }) as CreateEnquiryDto;

function setup() {
  const prisma: any = {
    enquiry: { findUnique: jest.fn().mockResolvedValue(null) },
    $transaction: jest.fn(),
  };
  const packages: any = { findActiveBySlug: jest.fn().mockResolvedValue({ id: 'pkg-1' }) };
  const uploads: any = { validateDeclaredAssets: jest.fn().mockResolvedValue([]) };
  const notifications: any = { enquiryOutbox: jest.fn().mockReturnValue([]), dispatchFor: jest.fn().mockResolvedValue(undefined) };
  return { svc: new EnquiriesService(prisma, packages, uploads, notifications), prisma, packages, uploads, notifications };
}

describe('EnquiriesService.createPublic', () => {
  it('returns the existing reference for a repeated idempotency key without touching the database again', async () => {
    const { svc, prisma } = setup();
    prisma.enquiry.findUnique.mockResolvedValue({ referenceNumber: 'RP-2026-000007' });
    await expect(svc.createPublic(dto(), 'key-1234567890abcdef')).resolves.toEqual({ referenceNumber: 'RP-2026-000007' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('recovers from a unique-key race by returning the winning request’s reference', async () => {
    const { svc, prisma } = setup();
    prisma.enquiry.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ referenceNumber: 'RP-2026-000001' });
    prisma.$transaction.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }));
    await expect(svc.createPublic(dto(), 'key-1234567890abcdef')).resolves.toEqual({ referenceNumber: 'RP-2026-000001' });
  });

  it('propagates unexpected database errors', async () => {
    const { svc, prisma } = setup();
    prisma.$transaction.mockRejectedValue(new Error('connection lost'));
    await expect(svc.createPublic(dto(), 'key-1234567890abcdef')).rejects.toThrow('connection lost');
  });

  it('rejects an unavailable package before writing anything', async () => {
    const { svc, packages, prisma } = setup();
    packages.findActiveBySlug.mockResolvedValue(null);
    await expect(svc.createPublic(dto({ packageSlug: 'gone' }), 'key-1234567890abcdef')).rejects.toThrow(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('requires a reference link or reference video in REFERENCE_REEL mode', async () => {
    const { svc } = setup();
    await expect(svc.createPublic(dto({ creationMode: 'REFERENCE_REEL' }), 'key-1234567890abcdef')).rejects.toThrow(/reference reel/i);
  });

  it('requires permission confirmation when files are attached', async () => {
    const { svc, uploads } = setup();
    uploads.validateDeclaredAssets.mockResolvedValue([{ assetType: 'OTHER', publicId: 'p', fileName: 'f', pendingId: '1' }]);
    await expect(svc.createPublic(dto({ assetPermissionConfirmed: false }), 'key-1234567890abcdef')).rejects.toThrow(/permission/i);
  });

  it('requires the mode-specific field', async () => {
    const { svc } = setup();
    await expect(svc.createPublic(dto({ creationMode: 'BUSINESS_WEBSITE', businessDescription: undefined }), 'key-1234567890abcdef')).rejects.toThrow(/website/i);
  });

  it('does not let an email dispatch failure fail the request', async () => {
    const { svc, prisma, notifications } = setup();
    prisma.$transaction.mockResolvedValue({ id: 'e1', referenceNumber: 'RP-2026-000002' });
    notifications.dispatchFor.mockRejectedValue(new Error('smtp down'));
    await expect(svc.createPublic(dto(), 'key-1234567890abcdef')).resolves.toEqual({ referenceNumber: 'RP-2026-000002' });
  });
});
