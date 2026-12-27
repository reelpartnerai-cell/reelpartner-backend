import { Logger } from '@nestjs/common';
import { Resend } from 'resend';
import { EmailMessage, EmailProvider, EmailSendResult } from './email.types';

export class ResendEmailProvider implements EmailProvider {
  readonly isConfigured = true;
  private readonly client: Resend;

  constructor(
    apiKey: string,
    private readonly from: string,
  ) {
    this.client = new Resend(apiKey);
  }

  async send(message: EmailMessage): Promise<EmailSendResult> {
    try {
      const { data, error } = await this.client.emails.send({
        from: this.from,
        to: message.to,
        subject: message.subject,
        html: message.html,
        text: message.text,
        replyTo: message.replyTo,
      });
      if (error || !data) return { status: 'FAILED', error: error?.message ?? 'Unknown Resend error' };
      return { status: 'SENT', providerMessageId: data.id };
    } catch (e) {
      return { status: 'FAILED', error: e instanceof Error ? e.message : String(e) };
    }
  }
}

/**
 * Development adapter used when RESEND_API_KEY is not set.
 * It NEVER pretends to deliver: the notification is recorded as SKIPPED and logged.
 */
export class DevEmailProvider implements EmailProvider {
  readonly isConfigured = false;
  private readonly logger = new Logger('DevEmail');

  async send(message: EmailMessage): Promise<EmailSendResult> {
    this.logger.warn(`Email NOT sent (no RESEND_API_KEY). to=${message.to} subject="${message.subject}"`);
    return { status: 'SKIPPED', reason: 'Email provider not configured (RESEND_API_KEY missing)' };
  }
}
