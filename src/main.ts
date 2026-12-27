import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp, setupSwagger } from './app.setup';
import { Env } from './config/env';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: false });
  configureApp(app);
  setupSwagger(app);

  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const port = config.get('PORT', { infer: true });
  await app.listen(port, '0.0.0.0');
  const logger = new Logger('Bootstrap');
  logger.log(`API listening on :${port}  (${config.get('NODE_ENV', { infer: true })}, storage=${config.get('STORAGE_DRIVER', { infer: true })})`);
  logger.log(`Health: /api/v1/health${config.get('SWAGGER_ENABLED', { infer: true }) ? '   Docs: /api/docs' : ''}`);
}

bootstrap().catch((err) => {
  // Fail fast with the readable message (e.g. invalid environment) instead of a Nest stack dump.
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
