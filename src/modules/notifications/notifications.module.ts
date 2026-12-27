import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Env } from '../../config/env';
import { EMAIL_PROVIDER, EmailProvider } from '../../integrations/resend/email.types';
import { DevEmailProvider, ResendEmailProvider } from '../../integrations/resend/resend-email.provider';
import { NotificationsService } from './notifications.service';

@Global()
@Module({
  providers: [
    {
      provide: EMAIL_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): EmailProvider => {
        const key = config.get('RESEND_API_KEY', { infer: true });
        const from = config.get('EMAIL_FROM', { infer: true });
        return key && from ? new ResendEmailProvider(key, from) : new DevEmailProvider();
      },
    },
    NotificationsService,
  ],
  exports: [NotificationsService, EMAIL_PROVIDER],
})
export class NotificationsModule {}
