import type { ResourceType } from '../../common/upload-rules';

export type Visibility = 'private' | 'public';

export interface UploadAuthorizationRequest {
  publicId: string;
  resourceType: ResourceType;
  mimeType: string;
  maxBytes: number;
  visibility: Visibility;
}

/** Tells the browser exactly how to upload one file (a plain multipart POST). */
export interface UploadAuthorization {
  provider: 'local' | 'cloudinary';
  url: string;
  method: 'POST';
  fileField: string;
  fields: Record<string, string>;
  expiresAt: string;
}

export interface AssetRef {
  publicId: string;
  resourceType: ResourceType;
  mimeType: string;
  fileName?: string;
  visibility?: Visibility;
}

/**
 * Storage abstraction. Business code only talks to this interface so
 * Cloudinary can be swapped for S3/R2/etc. without touching the modules.
 */
export interface StorageProvider {
  readonly name: 'local' | 'cloudinary';
  createUploadAuthorization(req: UploadAuthorizationRequest): Promise<UploadAuthorization>;
  /** Returns null when the object does not exist. */
  getMetadata(ref: AssetRef): Promise<{ bytes: number } | null>;
  /** Short-lived URL for a PRIVATE asset. */
  createAccessUrl(ref: AssetRef, ttlSeconds: number): Promise<{ url: string; expiresAt: string }>;
  /** Permanent URL for a PUBLIC asset (portfolio media). */
  getPublicUrl(ref: AssetRef): string;
  delete(ref: AssetRef): Promise<void>;
}

export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');
