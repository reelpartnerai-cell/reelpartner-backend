import { parseDurationMs } from './duration';
import { mimeMatches, sniffMime } from './file-sniff';
import { escapeHtml, redactUrl } from './redact';
import { slugify } from './slugify';
import { Paginated } from '../interfaces/paginated';
import { validateEnv } from '../../config/env';

describe('parseDurationMs', () => {
  it.each([['15m', 900_000], ['7d', 604_800_000], ['30s', 30_000], ['2h', 7_200_000], ['90', 90_000]])('%s', (input, ms) => {
    expect(parseDurationMs(input)).toBe(ms);
  });
  it('rejects garbage', () => expect(() => parseDurationMs('soon')).toThrow());
});

describe('sniffMime', () => {
  const pad = (b: number[]) => Buffer.concat([Buffer.from(b), Buffer.alloc(20)]);
  it('recognises real file signatures', () => {
    expect(sniffMime(pad([0x89, 0x50, 0x4e, 0x47]))).toBe('image/png');
    expect(sniffMime(pad([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffMime(Buffer.from('%PDF-1.7 ....'))).toBe('application/pdf');
    expect(sniffMime(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom'), Buffer.alloc(8)]))).toBe('video/mp4');
  });
  it('does not mistake scripts or text for media', () => {
    expect(sniffMime(Buffer.from('<?php echo "hi"; ?>   '))).toBeNull();
    expect(sniffMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(sniffMime(Buffer.from('tiny'))).toBeNull();
  });
  it('mimeMatches treats mp4/quicktime as interchangeable only', () => {
    expect(mimeMatches('video/quicktime', 'video/mp4')).toBe(true);
    expect(mimeMatches('image/png', 'video/mp4')).toBe(false);
    expect(mimeMatches('image/png', null)).toBe(false);
  });
});

describe('redaction & escaping', () => {
  it('redacts secrets in URLs', () => {
    expect(redactUrl('/api/v1/x?token=abc123&page=2')).toBe('/api/v1/x?token=[REDACTED]&page=2');
    expect(redactUrl('/a?password=hunter2')).toBe('/a?password=[REDACTED]');
  });
  it('escapes HTML', () => expect(escapeHtml('<script>"x"&\'y\'</script>')).toBe('&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;&lt;/script&gt;'));
});

describe('slugify', () => {
  it('produces url-safe slugs', () => {
    expect(slugify('  Three Reels — Special! ')).toBe('three-reels-special');
    expect(slugify('Café Ünïcode')).toBe('cafe-unicode');
  });
});

describe('Paginated', () => {
  it('computes meta', () => expect(new Paginated([1], 101, 2, 10).meta).toEqual({ page: 2, limit: 10, total: 101, totalPages: 11 }));
  it('has at least one page when empty', () => expect(new Paginated([], 0, 1, 10).meta.totalPages).toBe(1));
});

describe('validateEnv', () => {
  const ok = {
    DATABASE_URL: 'postgresql://u:p@localhost/db', FRONTEND_URL: 'http://localhost:3000', CORS_ORIGINS: 'http://localhost:3000',
    JWT_ACCESS_SECRET: 'a'.repeat(40), JWT_REFRESH_SECRET: 'b'.repeat(40),
  };
  it('applies defaults and treats empty strings as unset', () => {
    const env = validateEnv({ ...ok, COOKIE_DOMAIN: '', RESEND_API_KEY: '' });
    expect(env.PORT).toBe(4000);
    expect(env.STORAGE_DRIVER).toBe('local');
    expect(env.COOKIE_DOMAIN).toBeUndefined();
  });
  it('fails fast with readable messages', () => {
    expect(() => validateEnv({ ...ok, JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => validateEnv({ ...ok, JWT_REFRESH_SECRET: ok.JWT_ACCESS_SECRET })).toThrow(/must differ/);
    expect(() => validateEnv({ ...ok, STORAGE_DRIVER: 'cloudinary' })).toThrow(/CLOUDINARY_CLOUD_NAME/);
    expect(() => validateEnv({ ...ok, RESEND_API_KEY: 're_x' })).toThrow(/EMAIL_FROM/);
    expect(() => validateEnv({ ...ok, NODE_ENV: 'production', CORS_ORIGINS: '*', SWAGGER_ENABLED: 'false' })).toThrow(/wildcard/);
    expect(() => validateEnv({ ...ok, NODE_ENV: 'production' })).toThrow(/Swagger/);
  });
});
