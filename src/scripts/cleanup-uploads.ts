/** Manual trigger for the abandoned-upload cleanup that otherwise runs hourly inside the API. */
import 'reflect-metadata';
import { existsSync } from 'fs';
import { NestFactory } from '@nestjs/core';

if (existsSync('.env')) process.loadEnvFile('.env');

async function main() {
  const { AppModule } = await import('../app.module');
  const { UploadsService } = await import('../modules/uploads/uploads.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const removed = await app.get(UploadsService).cleanupAbandonedUploads();
  console.log(`Removed ${removed} abandoned upload(s).`);
  await app.close();
}

void main();
