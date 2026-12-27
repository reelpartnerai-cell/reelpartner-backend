import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary } from 'cloudinary';
import { MIME_TYPES } from '../../common/upload-rules';
import { Env } from '../../config/env';
import { AssetRef, StorageProvider, UploadAuthorization, UploadAuthorizationRequest } from '../storage/storage.types';

/**
 * Cloudinary adapter.
 *  - Browser uploads directly to Cloudinary using a server-signed request (the API secret never leaves the backend).
 *  - Customer assets use delivery type "authenticated": they have no public URL and are only reachable via
 *    expiring signed download URLs generated for administrators.
 *  - Portfolio media uses delivery type "upload" (public CDN URLs).
 */
@Injectable()
export class CloudinaryStorageProvider implements StorageProvider {
  readonly name = 'cloudinary' as const;
  private readonly cloudName: string;
  private readonly apiKey: string;
  private readonly apiSecret: string;

  constructor(config: ConfigService<Env, true>) {
    this.cloudName = config.get('CLOUDINARY_CLOUD_NAME', { infer: true }) ?? '';
    this.apiKey = config.get('CLOUDINARY_API_KEY', { infer: true }) ?? '';
    this.apiSecret = config.get('CLOUDINARY_API_SECRET', { infer: true }) ?? '';
    cloudinary.config({ cloud_name: this.cloudName, api_key: this.apiKey, api_secret: this.apiSecret, secure: true });
  }

  async createUploadAuthorization(req: UploadAuthorizationRequest): Promise<UploadAuthorization> {
    const timestamp = Math.floor(Date.now() / 1000);
    const params: Record<string, string | number> = {
      public_id: req.publicId,
      timestamp,
      type: req.visibility === 'private' ? 'authenticated' : 'upload',
    };
    const ext = MIME_TYPES[req.mimeType]?.ext;
    if (req.resourceType !== 'raw' && ext) params.allowed_formats = ext === 'jpg' ? 'jpg,jpeg' : ext;
    const signature = cloudinary.utils.api_sign_request(params, this.apiSecret);
    return {
      provider: 'cloudinary',
      url: `https://api.cloudinary.com/v1_1/${this.cloudName}/${req.resourceType}/upload`,
      method: 'POST',
      fileField: 'file',
      fields: Object.fromEntries([
        ...Object.entries(params).map(([k, v]) => [k, String(v)]),
        ['api_key', this.apiKey],
        ['signature', signature],
      ]),
      expiresAt: new Date((timestamp + 3600) * 1000).toISOString(), // Cloudinary rejects timestamps older than 1h
    };
  }

  async getMetadata(ref: AssetRef): Promise<{ bytes: number } | null> {
    try {
      const r = (await cloudinary.api.resource(ref.publicId, {
        resource_type: ref.resourceType,
        type: ref.visibility === 'public' ? 'upload' : 'authenticated',
      })) as { bytes: number };
      return { bytes: r.bytes };
    } catch (e: unknown) {
      if ((e as { error?: { http_code?: number } }).error?.http_code === 404) return null;
      throw e;
    }
  }

  async createAccessUrl(ref: AssetRef, ttlSeconds: number) {
    const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
    const format = ref.resourceType === 'raw' ? '' : (MIME_TYPES[ref.mimeType]?.ext ?? '');
    const url = cloudinary.utils.private_download_url(ref.publicId, format, {
      resource_type: ref.resourceType,
      type: 'authenticated',
      expires_at: expires,
      attachment: false,
    });
    return { url, expiresAt: new Date(expires * 1000).toISOString() };
  }

  getPublicUrl(ref: AssetRef): string {
    const ext = ref.resourceType === 'raw' ? '' : `.${MIME_TYPES[ref.mimeType]?.ext ?? ''}`;
    return `https://res.cloudinary.com/${this.cloudName}/${ref.resourceType}/upload/${ref.publicId}${ext}`;
  }

  async delete(ref: AssetRef): Promise<void> {
    await cloudinary.uploader.destroy(ref.publicId, {
      resource_type: ref.resourceType,
      type: ref.visibility === 'public' ? 'upload' : 'authenticated',
      invalidate: true,
    });
  }
}
