import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { timingSafeEqual } from 'crypto';
import { corsOrigins, Env } from './config/env';
import { LocalStorageProvider } from './integrations/storage/local-storage.provider';

export const API_PREFIX = 'api/v1';

/** Everything that must be identical in production, development and e2e tests. */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const env = { CORS_ORIGINS: config.get('CORS_ORIGINS', { infer: true }) };

  app.set('trust proxy', 1); // Railway/Render sit behind a proxy: needed for correct client IPs (rate limiting)
  app.disable('x-powered-by');
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { limit: '1mb', extended: true });

  // Strict headers everywhere; Swagger UI needs inline scripts so it alone gets a relaxed CSP.
  const strict = helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }); // portfolio media is embedded cross-origin
  const docs = helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } });
  app.use((req: Request, res: Response, next: NextFunction) => (req.path.startsWith('/api/docs') ? docs(req, res, next) : strict(req, res, next)));

  app.use(cookieParser());

  const allowed = corsOrigins(env);
  app.enableCors({
    origin: (origin, cb) => cb(null, !origin || allowed.includes(origin.replace(/\/$/, ''))),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'Idempotency-Key'],
    maxAge: 600,
  });

  app.setGlobalPrefix(API_PREFIX);
  app.enableShutdownHooks(); // graceful shutdown on SIGTERM/SIGINT (Railway/Render redeploys)

  // Development adapter: public portfolio media is served from disk. Private files are never served statically.
  if (config.get('STORAGE_DRIVER', { infer: true }) === 'local') {
    app.useStaticAssets(app.get(LocalStorageProvider).publicDir, { prefix: '/media/public', maxAge: '1h', index: false, dotfiles: 'deny' });
  }
}

export function setupSwagger(app: NestExpressApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  if (!config.get('SWAGGER_ENABLED', { infer: true })) return;

  if (config.get('NODE_ENV', { infer: true }) === 'production') {
    const user = config.get('SWAGGER_USER', { infer: true }) ?? '';
    const pass = config.get('SWAGGER_PASSWORD', { infer: true }) ?? '';
    const eq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
    app.use('/api/docs', (req: Request, res: Response, next: NextFunction) => {
      const [scheme, encoded] = (req.headers.authorization ?? '').split(' ');
      const [u = '', p = ''] = scheme === 'Basic' && encoded ? Buffer.from(encoded, 'base64').toString().split(/:(.*)/s) : [];
      if (eq(u, user) && eq(p, pass)) return next();
      res.setHeader('WWW-Authenticate', 'Basic realm="ReelPartner API docs"').status(401).send('Authentication required');
    });
  }

  const doc = new DocumentBuilder()
    .setTitle('ReelPartner.ai API')
    .setDescription('REST API for ReelPartner.ai - Your AI Video Marketing Partner.\n\nAdmin endpoints use an HTTP-only cookie session; mutating requests must send the `X-CSRF-Token` header.')
    .setVersion('1.0')
    .addCookieAuth('rp_access')
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, doc), { jsonDocumentUrl: 'api/docs-json' });
}
