import { AssetType } from '@prisma/client';

export type ResourceType = 'image' | 'video' | 'raw';

export const MB = 1024 * 1024;

export interface MimeInfo {
  ext: string;
  resourceType: ResourceType;
}

export const MIME_TYPES: Record<string, MimeInfo> = {
  'image/png': { ext: 'png', resourceType: 'image' },
  'image/jpeg': { ext: 'jpg', resourceType: 'image' },
  'image/webp': { ext: 'webp', resourceType: 'image' },
  'video/mp4': { ext: 'mp4', resourceType: 'video' },
  'video/quicktime': { ext: 'mov', resourceType: 'video' },
  'video/webm': { ext: 'webm', resourceType: 'video' },
  'application/pdf': { ext: 'pdf', resourceType: 'raw' },
};

const IMAGES = ['image/png', 'image/jpeg', 'image/webp'];
const VIDEOS = ['video/mp4', 'video/quicktime', 'video/webm'];

export interface AssetRule {
  mimes: string[];
  maxBytes: number;
}

/** Customer uploads attached to an enquiry. SVG is deliberately excluded (script injection). */
export const ASSET_RULES: Record<AssetType, AssetRule> = {
  BUSINESS_LOGO: { mimes: IMAGES, maxBytes: 5 * MB },
  PRODUCT_IMAGE: { mimes: IMAGES, maxBytes: 10 * MB },
  PRODUCT_VIDEO: { mimes: VIDEOS, maxBytes: 100 * MB },
  REFERENCE_VIDEO: { mimes: VIDEOS, maxBytes: 100 * MB },
  BRAND_GUIDELINE: { mimes: ['application/pdf'], maxBytes: 20 * MB },
  OTHER: { mimes: [...IMAGES, 'application/pdf'], maxBytes: 10 * MB },
};

export const PORTFOLIO_RULES = {
  thumbnail: { mimes: IMAGES, maxBytes: 5 * MB },
  video: { mimes: VIDEOS, maxBytes: 100 * MB },
} as const;

export const MAX_FILES_PER_SESSION = 10;
export const UPLOAD_SESSION_TTL_SECONDS = 2 * 60 * 60;
export const PUBLIC_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9/_\-.]{0,200}$/;
