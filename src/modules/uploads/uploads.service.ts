import { BadRequestException, Inject, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AssetType } from '@prisma/client';
import { randomUUID } from 'crypto';
import {
  ASSET_RULES, MAX_FILES_PER_SESSION, MIME_TYPES, PORTFOLIO_RULES, UPLOAD_SESSION_TTL_SECONDS,
} from '../../common/upload-rules';
import { Env } from '../../config/env';
import { PrismaService } from '../../database/prisma.service';
import { STORAGE_PROVIDER, StorageProvider } from '../../integrations/storage/storage.types';
import { EnquirySignatureDto, PortfolioSignatureDto } from './dto/upload.dto';

export interface DeclaredAsset {
  publicId: string;
  fileName: string;
  assetType: AssetType;
}

export interface ValidatedAsset extends DeclaredAsset {
  pendingId: string;
  mimeType: string;
  resourceType: string;
  fileSize: number;
  storageProvider: string;
}

const ACCESS_URL_TTL_SECONDS = 300;

@Injectable()
export class UploadsService {
  private readonly logger = new Logger(UploadsService.name);
  private readonly sessionSecret: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    config: ConfigService<Env, true>,
  ) {
    this.sessionSecret = `${config.get('JWT_ACCESS_SECRET', { infer: true })}:upload-session`;
  }

  /** Authorises one customer file upload, creating (or continuing) a short-lived submission session. */
  async createEnquirySignature(dto: EnquirySignatureDto) {
    const rule = ASSET_RULES[dto.assetType];
    const mime = MIME_TYPES[dto.mimeType];
    if (!mime || !rule.mimes.includes(dto.mimeType)) {
      throw new BadRequestException(`File type ${dto.mimeType} is not allowed for ${dto.assetType.toLowerCase().replace('_', ' ')}`);
    }
    if (dto.fileSize > rule.maxBytes) {
      throw new BadRequestException(`File is too large (max ${Math.round(rule.maxBytes / 1024 / 1024)} MB for this file type)`);
    }

    const sessionId = dto.sessionToken ? await this.verifySession(dto.sessionToken) : randomUUID();
    const used = await this.prisma.pendingUpload.count({ where: { sessionId } });
    if (used >= MAX_FILES_PER_SESSION) throw new BadRequestException(`You can attach up to ${MAX_FILES_PER_SESSION} files per request`);

    const publicId = `enquiries/${sessionId}/${randomUUID()}${mime.resourceType === 'raw' ? `.${mime.ext}` : ''}`;
    const expiresAt = new Date(Date.now() + UPLOAD_SESSION_TTL_SECONDS * 1000);
    await this.prisma.pendingUpload.create({
      data: {
        sessionId, publicId, storageProvider: this.storage.name, resourceType: mime.resourceType,
        assetType: dto.assetType, mimeType: dto.mimeType, maxBytes: rule.maxBytes, expiresAt,
      },
    });

    const upload = await this.storage.createUploadAuthorization({
      publicId, resourceType: mime.resourceType, mimeType: dto.mimeType, maxBytes: rule.maxBytes, visibility: 'private',
    });
    const sessionToken = dto.sessionToken ?? (await this.jwt.signAsync({ typ: 'upload-session', sid: sessionId }, { secret: this.sessionSecret, expiresIn: UPLOAD_SESSION_TTL_SECONDS }));
    return { sessionToken, upload, asset: { publicId, assetType: dto.assetType, fileName: dto.fileName } };
  }

  /** Portfolio media is public (served from the CDN), so it is uploaded without an enquiry session. */
  async createPortfolioSignature(dto: PortfolioSignatureDto) {
    const rule = PORTFOLIO_RULES[dto.kind];
    const mime = MIME_TYPES[dto.mimeType];
    if (!mime || !(rule.mimes as readonly string[]).includes(dto.mimeType)) throw new BadRequestException(`File type ${dto.mimeType} is not allowed for a portfolio ${dto.kind}`);
    if (dto.fileSize > rule.maxBytes) throw new BadRequestException(`File is too large (max ${Math.round(rule.maxBytes / 1024 / 1024)} MB)`);

    const publicId = `portfolio/${randomUUID()}`;
    const upload = await this.storage.createUploadAuthorization({
      publicId, resourceType: mime.resourceType, mimeType: dto.mimeType, maxBytes: rule.maxBytes, visibility: 'public',
    });
    const finalUrl = this.storage.getPublicUrl({ publicId, resourceType: mime.resourceType, mimeType: dto.mimeType, visibility: 'public' });
    return { upload, finalUrl };
  }

  async verifySession(token: string): Promise<string> {
    try {
      const p = await this.jwt.verifyAsync<{ typ: string; sid: string }>(token, { secret: this.sessionSecret });
      if (p.typ !== 'upload-session' || !p.sid) throw new Error('bad type');
      return p.sid;
    } catch {
      throw new UnauthorizedException('Your upload session has expired. Please re-attach your files.');
    }
  }

  /**
   * Verifies every declared file: it must have been authorised in THIS session, not yet used,
   * actually exist in storage, and respect the size limit. Metadata comes from storage, not the client.
   */
  async validateDeclaredAssets(sessionToken: string | undefined, declared: DeclaredAsset[]): Promise<ValidatedAsset[]> {
    if (declared.length === 0) return [];
    if (!sessionToken) throw new BadRequestException('uploadSessionToken is required when attaching files');
    const sessionId = await this.verifySession(sessionToken);
    if (new Set(declared.map((d) => d.publicId)).size !== declared.length) throw new BadRequestException('Duplicate file references');

    const pendings = await this.prisma.pendingUpload.findMany({ where: { sessionId, publicId: { in: declared.map((d) => d.publicId) } } });
    const out: ValidatedAsset[] = [];
    for (const d of declared) {
      const p = pendings.find((x) => x.publicId === d.publicId);
      if (!p || p.assetType !== d.assetType) throw new BadRequestException(`File "${d.fileName}" was not authorised for upload`);
      if (p.claimedAt) throw new BadRequestException(`File "${d.fileName}" has already been submitted`);
      const meta = await this.storage.getMetadata({ publicId: p.publicId, resourceType: p.resourceType as never, mimeType: p.mimeType, visibility: 'private' });
      if (!meta) throw new BadRequestException(`File "${d.fileName}" was not uploaded successfully. Please attach it again.`);
      if (meta.bytes > p.maxBytes) {
        await this.safeDelete(p);
        throw new BadRequestException(`File "${d.fileName}" is larger than allowed`);
      }
      out.push({ ...d, pendingId: p.id, mimeType: p.mimeType, resourceType: p.resourceType, fileSize: meta.bytes, storageProvider: p.storageProvider });
    }
    return out;
  }

  async getAdminAccessUrl(assetId: string) {
    const asset = await this.prisma.enquiryAsset.findUnique({ where: { id: assetId } });
    if (!asset) throw new NotFoundException('Asset not found');
    const { url, expiresAt } = await this.storage.createAccessUrl(
      { publicId: asset.storagePublicId, resourceType: asset.resourceType as never, mimeType: asset.mimeType, fileName: asset.fileName, visibility: 'private' },
      ACCESS_URL_TTL_SECONDS,
    );
    return { url, expiresAt, fileName: asset.fileName, mimeType: asset.mimeType };
  }

  /** Deletes files that were uploaded but never attached to a submitted enquiry. */
  @Cron(CronExpression.EVERY_HOUR)
  async cleanupAbandonedUploads(): Promise<number> {
    const stale = await this.prisma.pendingUpload.findMany({ where: { claimedAt: null, expiresAt: { lt: new Date() } }, take: 200 });
    for (const p of stale) {
      await this.safeDelete(p);
      await this.prisma.pendingUpload.delete({ where: { id: p.id } }).catch(() => undefined);
    }
    // Claimed rows are bookkeeping only; drop them after a week.
    await this.prisma.pendingUpload.deleteMany({ where: { claimedAt: { lt: new Date(Date.now() - 7 * 86_400_000) } } });
    if (stale.length) this.logger.log(`Removed ${stale.length} abandoned upload(s)`);
    return stale.length;
  }

  private async safeDelete(p: { publicId: string; resourceType: string; mimeType: string }) {
    try {
      await this.storage.delete({ publicId: p.publicId, resourceType: p.resourceType as never, mimeType: p.mimeType, visibility: 'private' });
    } catch (e) {
      this.logger.warn(`Could not delete ${p.publicId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
