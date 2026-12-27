import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { CreationMode, EnquiryStatus, Prisma } from '@prisma/client';
import { Paginated } from '../../common/interfaces/paginated';
import { PrismaService } from '../../database/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PackagesService } from '../packages/packages.service';
import { UploadsService } from '../uploads/uploads.service';
import { CreateEnquiryDto, EnquiryQueryDto } from './dto/enquiry.dto';

type Tx = Prisma.TransactionClient;

@Injectable()
export class EnquiriesService {
  private readonly logger = new Logger(EnquiriesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly packages: PackagesService,
    private readonly uploads: UploadsService,
    private readonly notifications: NotificationsService,
  ) {}

  // ───────────────────────── public ─────────────────────────

  /** Idempotent: the same Idempotency-Key always yields the same reference number and never a second row. */
  async createPublic(dto: CreateEnquiryDto, idempotencyKey: string): Promise<{ referenceNumber: string }> {
    const existing = await this.findByKey(idempotencyKey);
    if (existing) return existing;

    this.assertModeRequirements(dto);

    let packageId: string | null = null;
    if (dto.packageSlug) {
      const pkg = await this.packages.findActiveBySlug(dto.packageSlug);
      if (!pkg) throw new BadRequestException('The selected package is not available');
      packageId = pkg.id;
    }

    const assets = await this.uploads.validateDeclaredAssets(dto.uploadSessionToken, dto.assets ?? []);
    if (assets.length > 0 && !dto.assetPermissionConfirmed) {
      throw new BadRequestException('Please confirm you have permission to use the uploaded files');
    }
    if (dto.creationMode === CreationMode.REFERENCE_REEL && !dto.referenceUrl && !assets.some((a) => a.assetType === 'REFERENCE_VIDEO')) {
      throw new BadRequestException('Please provide a reference reel link or upload a reference video');
    }

    try {
      const enquiry = await this.prisma.$transaction(async (tx) => {
        const referenceNumber = await this.nextReferenceNumber(tx);
        const created = await tx.enquiry.create({
          data: {
            referenceNumber,
            idempotencyKey,
            creationMode: dto.creationMode,
            businessName: dto.businessName,
            businessWebsite: dto.businessWebsite,
            businessDescription: dto.businessDescription,
            industry: dto.industry,
            productName: dto.productName,
            referenceUrl: dto.referenceUrl,
            referenceDescription: dto.referenceDescription,
            targetAudience: dto.targetAudience,
            targetCountry: dto.targetCountry,
            preferredLanguage: dto.preferredLanguage,
            videoDuration: dto.videoDuration,
            marketingObjective: dto.marketingObjective,
            additionalRequirements: dto.additionalRequirements,
            customerName: dto.customerName,
            customerEmail: dto.customerEmail,
            whatsappNumber: dto.whatsappNumber,
            country: dto.country,
            preferredContactMethod: dto.preferredContactMethod,
            packageId,
            consentGiven: dto.consentGiven,
            assetPermissionConfirmed: dto.assetPermissionConfirmed ?? false,
            utmSource: dto.utmSource,
            utmMedium: dto.utmMedium,
            utmCampaign: dto.utmCampaign,
            utmContent: dto.utmContent,
            utmTerm: dto.utmTerm,
            statusHistory: { create: { previousStatus: null, newStatus: EnquiryStatus.NEW } },
            assets: {
              create: assets.map((a) => ({
                fileName: a.fileName, storageProvider: a.storageProvider, storagePublicId: a.publicId,
                resourceType: a.resourceType, mimeType: a.mimeType, fileSize: a.fileSize, assetType: a.assetType,
              })),
            },
            notifications: { create: this.notifications.enquiryOutbox(dto.customerEmail) },
          },
        });
        if (assets.length > 0) {
          const claimed = await tx.pendingUpload.updateMany({
            where: { id: { in: assets.map((a) => a.pendingId) }, claimedAt: null },
            data: { claimedAt: new Date() },
          });
          if (claimed.count !== assets.length) throw new ConflictException('One or more files were already submitted');
        }
        return created;
      });

      // The enquiry is committed; email problems can no longer lose it. Failures are retried by cron.
      this.notifications.dispatchFor({ enquiryId: enquiry.id }).catch((err) => this.logger.error(`Email dispatch failed: ${String(err)}`));
      return { referenceNumber: enquiry.referenceNumber };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const raced = await this.findByKey(idempotencyKey);
        if (raced) return raced; // two identical requests raced: return the winner's reference
      }
      throw e;
    }
  }

  private async findByKey(key: string) {
    const row = await this.prisma.enquiry.findUnique({ where: { idempotencyKey: key }, select: { referenceNumber: true } });
    return row ? { referenceNumber: row.referenceNumber } : null;
  }

  private assertModeRequirements(dto: CreateEnquiryDto): void {
    if (dto.creationMode === CreationMode.BUSINESS_WEBSITE && !dto.businessWebsite) throw new BadRequestException('Business website is required for this option');
    if (dto.creationMode === CreationMode.BUSINESS_DESCRIPTION && !dto.businessDescription) throw new BadRequestException('Business description is required for this option');
  }

  /** Race-safe, gap-free per-year counter: a single atomic UPSERT row-locks the counter until the tx ends. */
  private async nextReferenceNumber(tx: Tx): Promise<string> {
    const year = new Date().getUTCFullYear();
    const rows = await tx.$queryRaw<{ value: number }[]>`
      INSERT INTO "ReferenceCounter" ("year", "lastValue") VALUES (${year}, 1)
      ON CONFLICT ("year") DO UPDATE SET "lastValue" = "ReferenceCounter"."lastValue" + 1
      RETURNING "lastValue" AS value`;
    return `RP-${year}-${String(rows[0].value).padStart(6, '0')}`;
  }

  // ───────────────────────── admin ─────────────────────────

  async list(q: EnquiryQueryDto) {
    const and: Prisma.EnquiryWhereInput[] = [];
    const contains = (v: string) => ({ contains: v, mode: 'insensitive' as const });
    if (q.q) {
      and.push({ OR: [{ referenceNumber: contains(q.q) }, { customerName: contains(q.q) }, { customerEmail: contains(q.q) }, { businessName: contains(q.q) }] });
    }
    if (q.status) and.push({ status: q.status });
    if (q.industry) and.push({ industry: contains(q.industry) });
    if (q.country) and.push({ country: contains(q.country) });
    if (q.creationMode) and.push({ creationMode: q.creationMode });
    if (q.packageId) and.push({ packageId: q.packageId });
    if (q.assignedToId) and.push({ assignedToId: q.assignedToId });
    if (q.customerName) and.push({ customerName: contains(q.customerName) });
    if (q.customerEmail) and.push({ customerEmail: contains(q.customerEmail) });
    if (q.referenceNumber) and.push({ referenceNumber: contains(q.referenceNumber) });
    if (q.dateFrom || q.dateTo) {
      const range: Prisma.DateTimeFilter = {};
      if (q.dateFrom) range.gte = new Date(q.dateFrom);
      if (q.dateTo) {
        const end = new Date(q.dateTo);
        if (/^\d{4}-\d{2}-\d{2}$/.test(q.dateTo)) end.setUTCHours(23, 59, 59, 999); // date-only => whole day
        range.lte = end;
      }
      and.push({ createdAt: range });
    }
    const where: Prisma.EnquiryWhereInput = and.length ? { AND: and } : {};

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.enquiry.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.limit, take: q.limit,
        select: {
          id: true, referenceNumber: true, customerName: true, businessName: true, customerEmail: true, whatsappNumber: true,
          country: true, industry: true, creationMode: true, status: true, createdAt: true,
          package: { select: { name: true, slug: true } }, assignedTo: { select: { id: true, fullName: true } },
        },
      }),
      this.prisma.enquiry.count({ where }),
    ]);
    return new Paginated(rows, total, q.page, q.limit);
  }

  async getById(id: string) {
    const enquiry = await this.prisma.enquiry.findUnique({
      where: { id },
      include: {
        package: { select: { id: true, name: true, slug: true, price: true, currency: true } },
        assignedTo: { select: { id: true, fullName: true, email: true } },
        assets: { orderBy: { createdAt: 'asc' } },
        notifications: { select: { id: true, recipient: true, notificationType: true, deliveryStatus: true, retryCount: true, lastError: true, createdAt: true } },
      },
    });
    if (!enquiry) throw new NotFoundException('Enquiry not found');
    return { ...enquiry, package: enquiry.package ? { ...enquiry.package, price: Number(enquiry.package.price) } : null };
  }

  async updateStatus(id: string, status: EnquiryStatus, adminId: string) {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.enquiry.findUnique({ where: { id }, select: { status: true } });
      if (!current) throw new NotFoundException('Enquiry not found');
      if (current.status === status) throw new BadRequestException(`Enquiry is already ${status}`);
      const updated = await tx.enquiry.update({ where: { id }, data: { status }, select: { id: true, status: true, updatedAt: true } });
      await tx.enquiryStatusHistory.create({ data: { enquiryId: id, previousStatus: current.status, newStatus: status, changedById: adminId } });
      return updated;
    });
  }

  async assign(id: string, assignedToId: string | null) {
    if (assignedToId) {
      const user = await this.prisma.user.findUnique({ where: { id: assignedToId }, select: { isActive: true } });
      if (!user || !user.isActive) throw new BadRequestException('Selected administrator does not exist or is inactive');
    }
    await this.assertExists(id);
    return this.prisma.enquiry.update({ where: { id }, data: { assignedToId }, select: { id: true, assignedTo: { select: { id: true, fullName: true } } } });
  }

  async addNote(id: string, adminId: string, content: string) {
    await this.assertExists(id);
    return this.prisma.enquiryNote.create({ data: { enquiryId: id, adminId, content }, include: { admin: { select: { id: true, fullName: true } } } });
  }

  async listNotes(id: string) {
    await this.assertExists(id);
    return this.prisma.enquiryNote.findMany({ where: { enquiryId: id }, orderBy: { createdAt: 'desc' }, include: { admin: { select: { id: true, fullName: true } } } });
  }

  async history(id: string) {
    await this.assertExists(id);
    return this.prisma.enquiryStatusHistory.findMany({ where: { enquiryId: id }, orderBy: { createdAt: 'desc' }, include: { changedBy: { select: { id: true, fullName: true } } } });
  }

  async listAssets(id: string) {
    await this.assertExists(id);
    return this.prisma.enquiryAsset.findMany({ where: { enquiryId: id }, orderBy: { createdAt: 'asc' } });
  }

  async dashboard() {
    const [grouped, total, unreadMessages, recent] = await this.prisma.$transaction([
      this.prisma.enquiry.groupBy({ by: ['status'], orderBy: { status: 'asc' }, _count: { _all: true } }),
      this.prisma.enquiry.count(),
      this.prisma.contactMessage.count({ where: { status: 'NEW' } }),
      this.prisma.enquiry.findMany({
        orderBy: { createdAt: 'desc' }, take: 5,
        select: { id: true, referenceNumber: true, customerName: true, businessName: true, status: true, createdAt: true },
      }),
    ]);
    const byStatus = Object.fromEntries(Object.values(EnquiryStatus).map((s) => [s, 0])) as Record<EnquiryStatus, number>;
    for (const g of grouped) byStatus[g.status] = (g._count as { _all: number })._all;
    return {
      totalEnquiries: total,
      newEnquiries: byStatus.NEW,
      contacted: byStatus.CONTACTED,
      confirmed: byStatus.CONFIRMED,
      inProduction: byStatus.IN_PRODUCTION,
      delivered: byStatus.DELIVERED,
      byStatus,
      unreadContactMessages: unreadMessages,
      recentEnquiries: recent,
    };
  }

  private async assertExists(id: string) {
    if (!(await this.prisma.enquiry.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('Enquiry not found');
  }
}
