export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}

export type EmailSendResult =
  | { status: 'SENT'; providerMessageId: string }
  | { status: 'SKIPPED'; reason: string }
  | { status: 'FAILED'; error: string };

export interface EmailProvider {
  readonly isConfigured: boolean;
  send(message: EmailMessage): Promise<EmailSendResult>;
}

export const EMAIL_PROVIDER = Symbol('EMAIL_PROVIDER');
