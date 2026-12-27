import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DeliveryStatus, EmailNotification, NotificationType, Prisma } from '@prisma/client';
import { Env } from '../../config/env';
import { PrismaService } from '../../database/prisma.service';
import { EMAIL_PROVIDER, EmailMessage, EmailProvider } from '../../integrations/resend/email.types';
import { buildContactEmail, buildEnquiryEmail } from './email-templates';

export const MAX_EMAIL_RETRIES = 5;

/**
 * Database-backed notification outbox.
 * Rows are written inside the same transaction as the enquiry, so an email failure can never lose an enquiry.
 * A cron job retries PENDING/FAILED rows with exponential backoff - no Redis or queue needed at this scale.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly adminEmail?: string;
  private readonly frontendUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(EMAIL_PROVIDER) private readonly email: EmailProvider,
    config: ConfigService<Env, true>,
  ) {
    this.adminEmail = config.get('ADMIN_NOTIFICATION_EMAIL', { infer: true });
    this.frontendUrl = config.get('FRONTEND_URL', { infer: true }).replace(/\/$/, '');
    if (!this.email.isConfigured) this.logger.warn('RESEND_API_KEY not set: emails will be recorded as SKIPPED and not delivered.');
    if (!this.adminEmail) this.logger.warn('ADMIN_NOTIFICATION_EMAIL not set: admins will not be emailed about new enquiries.');
  }

  /** Outbox rows to create inside the enquiry transaction. */
  enquiryOutbox(customerEmail: string): Prisma.EmailNotificationCreateWithoutEnquiryInput[] {
    const rows: Prisma.EmailNotificationCreateWithoutEnquiryInput[] = [
      { recipient: customerEmail, notificationType: NotificationType.CUSTOMER_CONFIRMATION },
    ];
    if (this.adminEmail) rows.unshift({ recipient: this.adminEmail, notificationType: NotificationType.ADMIN_NEW_ENQUIRY });
    return rows;
  }

  contactOutbox(): Prisma.EmailNotificationCreateWithoutContactMessageInput[] {
    return this.adminEmail ? [{ recipient: this.adminEmail, notificationType: NotificationType.ADMIN_NEW_CONTACT }] : [];
  }

  /** Called right after the transaction commits. Never throws. */
  async dispatchFor(where: { enquiryId?: string; contactMessageId?: string }): Promise<void> {
    try {
      const pending = await this.prisma.emailNotification.findMany({ where: { ...where, deliveryStatus: DeliveryStatus.PENDING } });
      for (const n of pending) await this.attempt(n);
    } catch (e) {
      this.logger.error(`Dispatch failed (will be retried by cron): ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async retryDue(): Promise<void> {
    const candidates = await this.prisma.emailNotification.findMany({
      where: { deliveryStatus: { in: [DeliveryStatus.PENDING, DeliveryStatus.FAILED] }, retryCount: { lt: MAX_EMAIL_RETRIES } },
      take: 50,
      orderBy: { updatedAt: 'asc' },
    });
    const now = Date.now();
    for (const n of candidates) {
      const backoffMs = Math.min(60_000 * 2 ** n.retryCount, 3_600_000);
      if (now - n.updatedAt.getTime() >= backoffMs) await this.attempt(n);
    }
  }

  private async attempt(n: EmailNotification): Promise<void> {
    // Optimistic claim: only the worker that matches updatedAt wins, so a row is never sent twice concurrently.
    const claim = await this.prisma.emailNotification.updateMany({
      where: { id: n.id, updatedAt: n.updatedAt, deliveryStatus: { in: [DeliveryStatus.PENDING, DeliveryStatus.FAILED] } },
      data: { retryCount: { increment: 1 } },
    });
    if (claim.count === 0) return;

    const message = await this.compose(n);
    if (!message) {
      await this.prisma.emailNotification.update({ where: { id: n.id }, data: { deliveryStatus: DeliveryStatus.FAILED, lastError: 'Source record not found' } });
      return;
    }
    const result = await this.email.send(message);
    if (result.status === 'SENT') {
      await this.prisma.emailNotification.update({ where: { id: n.id }, data: { deliveryStatus: DeliveryStatus.SENT, providerMessageId: result.providerMessageId, lastError: null } });
    } else if (result.status === 'SKIPPED') {
      await this.prisma.emailNotification.update({ where: { id: n.id }, data: { deliveryStatus: DeliveryStatus.SKIPPED, lastError: result.reason } });
    } else {
      this.logger.warn(`Email ${n.id} failed (attempt ${n.retryCount + 1}): ${result.error}`);
      await this.prisma.emailNotification.update({ where: { id: n.id }, data: { deliveryStatus: DeliveryStatus.FAILED, lastError: result.error.slice(0, 500) } });
    }
  }

  private async compose(n: EmailNotification): Promise<EmailMessage | null> {
    if (n.enquiryId) {
      const enquiry = await this.prisma.enquiry.findUnique({ where: { id: n.enquiryId }, include: { package: true } });
      if (!enquiry) return null;
      return { to: n.recipient, ...buildEnquiryEmail(n.notificationType, enquiry, this.frontendUrl) };
    }
    if (n.contactMessageId) {
      const msg = await this.prisma.contactMessage.findUnique({ where: { id: n.contactMessageId } });
      if (!msg) return null;
      return { to: n.recipient, ...buildContactEmail(msg, this.frontendUrl) };
    }
    return null;
  }
}
