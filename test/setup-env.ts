import { existsSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

// Integration tests run against a dedicated database so they can truncate tables freely.
if (existsSync('.env')) process.loadEnvFile('.env');

const base = process.env.DATABASE_URL ?? 'postgresql://reelpartner:reelpartner_dev@localhost:5432/reelpartner?schema=public';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? base.replace(/\/reelpartner(\?|$)/, '/reelpartner_test$1');
if (!/reelpartner_test/.test(process.env.DATABASE_URL)) throw new Error('Refusing to run e2e tests against a non-test database');

Object.assign(process.env, {
  NODE_ENV: 'test',
  THROTTLE_DISABLED: 'true',
  FRONTEND_URL: 'http://localhost:3000',
  CORS_ORIGINS: 'http://localhost:3000',
  API_PUBLIC_URL: 'http://localhost:4000',
  JWT_ACCESS_SECRET: 'test-access-secret-test-access-secret-0123456789',
  JWT_REFRESH_SECRET: 'test-refresh-secret-test-refresh-secret-0123456789',
  STORAGE_DRIVER: 'local',
  LOCAL_STORAGE_DIR: join(tmpdir(), 'reelpartner-e2e-storage'),
  ADMIN_NOTIFICATION_EMAIL: 'ops@reelpartner.test',
  RESEND_API_KEY: '',
  SWAGGER_ENABLED: 'false',
});
delete process.env.RESEND_API_KEY;
