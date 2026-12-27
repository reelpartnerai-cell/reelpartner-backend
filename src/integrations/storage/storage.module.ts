import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { Env } from '../../config/env';
import { CloudinaryStorageProvider } from '../cloudinary/cloudinary-storage.provider';
import { LocalStorageProvider } from './local-storage.provider';
import { STORAGE_PROVIDER, StorageProvider } from './storage.types';

@Global()
@Module({
  imports: [JwtModule.register({})],
  providers: [
    LocalStorageProvider,
    {
      provide: STORAGE_PROVIDER,
      inject: [ConfigService, LocalStorageProvider],
      useFactory: (config: ConfigService<Env, true>, local: LocalStorageProvider): StorageProvider =>
        config.get('STORAGE_DRIVER', { infer: true }) === 'cloudinary' ? new CloudinaryStorageProvider(config) : local,
    },
  ],
  exports: [STORAGE_PROVIDER, LocalStorageProvider],
})
export class StorageModule {}
