import { BadRequestException, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createReadStream, existsSync } from 'fs';
import { mkdir, stat, unlink, writeFile } from 'fs/promises';
import { dirname, join, resolve, sep } from 'path';
import { Env } from '../../config/env';
import { PUBLIC_ID_PATTERN, MIME_TYPES } from '../../common/upload-rules';
import { mimeMatches, sniffMime } from '../../common/utils/file-sniff';
import {
  AssetRef,
  StorageProvider,
  UploadAuthorization,
  UploadAuthorizationRequest,
  Visibility,
} from './storage.types';

interface UploadClaims {
  typ: 'local-upload';
  pid: string;
  mime: string;
  max: number;
  vis: Visibility;
}
interface DownloadClaims {
  typ: 'local-download';
  pid: string;
  mime: string;
  name: string;
}

/**
 * Development storage adapter: files live on local disk.
 *  - private files are never served statically; they are only reachable through short-lived signed URLs
 *  - public files (portfolio media) are served from /media/public
 * Not suitable for production on ephemeral filesystems (Railway/Render) - use Cloudinary there.
 */
@Injectable()
export class LocalStorageProvider implements StorageProvider {
  readonly name = 'local' as const;
  private readonly logger = new Logger(LocalStorageProvider.name);
  readonly root: string;
  private readonly secret: string;
  private readonly apiUrl: string;

  constructor(
    config: ConfigService<Env, true>,
    private readonly jwt: JwtService,
  ) {
    this.root = resolve(config.get('LOCAL_STORAGE_DIR', { infer: true }));
    this.secret = `${config.get('JWT_ACCESS_SECRET', { infer: true })}:local-storage`;
    this.apiUrl = config.get('API_PUBLIC_URL', { infer: true }).replace(/\/$/, '');
  }

  get publicDir(): string {
    return join(this.root, 'public');
  }

  async createUploadAuthorization(req: UploadAuthorizationRequest): Promise<UploadAuthorization> {
    const ttl = 15 * 60;
    const claims: UploadClaims = { typ: 'local-upload', pid: req.publicId, mime: req.mimeType, max: req.maxBytes, vis: req.visibility };
    const token = await this.jwt.signAsync(claims, { secret: this.secret, expiresIn: ttl });
    return {
      provider: 'local',
      url: `${this.apiUrl}/api/v1/uploads/local/${token}`,
      method: 'POST',
      fileField: 'file',
      fields: {},
      expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
    };
  }

  /** Called by the upload controller once the browser posts the file. */
  async receiveUpload(token: string, file: { buffer: Buffer; size: number; mimetype: string } | undefined): Promise<void> {
    let claims: UploadClaims;
    try {
      claims = await this.jwt.verifyAsync<UploadClaims>(token, { secret: this.secret });
    } catch {
      throw new UnauthorizedException('Upload authorisation is invalid or has expired');
    }
    if (claims.typ !== 'local-upload') throw new UnauthorizedException('Invalid upload token');
    if (!file) throw new BadRequestException('No file received');
    if (file.size > claims.max) throw new BadRequestException('File is larger than the permitted size');
    if (file.mimetype !== claims.mime) throw new BadRequestException('File type does not match the authorised type');
    if (!mimeMatches(claims.mime, sniffMime(file.buffer))) {
      throw new BadRequestException('File contents do not match the declared file type');
    }
    const path = this.pathFor(claims.pid, claims.vis, claims.mime);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, file.buffer, { flag: 'wx' }).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'EEXIST') throw new BadRequestException('This upload slot has already been used');
      throw e;
    });
  }

  async getMetadata(ref: AssetRef): Promise<{ bytes: number } | null> {
    try {
      const s = await stat(this.pathFor(ref.publicId, ref.visibility ?? 'private', ref.mimeType));
      return { bytes: s.size };
    } catch {
      return null;
    }
  }

  async createAccessUrl(ref: AssetRef, ttlSeconds: number) {
    const claims: DownloadClaims = { typ: 'local-download', pid: ref.publicId, mime: ref.mimeType, name: ref.fileName ?? 'file' };
    const token = await this.jwt.signAsync(claims, { secret: this.secret, expiresIn: ttlSeconds });
    return {
      url: `${this.apiUrl}/api/v1/uploads/local/download?token=${token}`,
      expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
    };
  }

  async openDownload(token: string) {
    let claims: DownloadClaims;
    try {
      claims = await this.jwt.verifyAsync<DownloadClaims>(token, { secret: this.secret });
    } catch {
      throw new UnauthorizedException('Download link is invalid or has expired');
    }
    if (claims.typ !== 'local-download') throw new UnauthorizedException('Invalid download token');
    const path = this.pathFor(claims.pid, 'private', claims.mime);
    if (!existsSync(path)) throw new NotFoundException('File not found');
    return { stream: createReadStream(path), mimeType: claims.mime, fileName: claims.name };
  }

  getPublicUrl(ref: AssetRef): string {
    return `${this.apiUrl}/media/public/${ref.publicId}.${MIME_TYPES[ref.mimeType]?.ext ?? 'bin'}`;
  }

  async delete(ref: AssetRef): Promise<void> {
    await unlink(this.pathFor(ref.publicId, ref.visibility ?? 'private', ref.mimeType)).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') this.logger.warn(`Could not delete ${ref.publicId}: ${e.message}`);
    });
  }

  /** Resolves a path and guarantees it stays inside the storage root (no traversal). */
  private pathFor(publicId: string, visibility: Visibility, mimeType: string): string {
    if (!PUBLIC_ID_PATTERN.test(publicId) || publicId.includes('..')) throw new BadRequestException('Invalid file identifier');
    const ext = MIME_TYPES[mimeType]?.ext;
    if (!ext) throw new BadRequestException('Unsupported file type');
    const base = join(this.root, visibility);
    const full = resolve(base, `${publicId}.${ext}`);
    if (!full.startsWith(base + sep)) throw new BadRequestException('Invalid file identifier');
    return full;
  }
}
