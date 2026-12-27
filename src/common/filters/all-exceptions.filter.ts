import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { ThrottlerException } from '@nestjs/throttler';
import type { Response } from 'express';
import { Env } from '../../config/env';

export interface FieldError {
  field: string;
  message: string;
}

/** Carries field-level validation errors through the exception pipeline. */
export class ValidationFailedException extends HttpException {
  constructor(public readonly errors: FieldError[]) {
    super({ message: 'Validation failed', errors }, HttpStatus.BAD_REQUEST);
  }
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');
  private readonly isProd: boolean;

  constructor(config: ConfigService<Env, true>) {
    this.isProd = config.get('NODE_ENV', { infer: true }) === 'production';
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const { status, message, errors } = this.normalise(exception);

    if (status >= 500) {
      this.logger.error(exception instanceof Error ? (exception.stack ?? exception.message) : String(exception));
    }

    const body: Record<string, unknown> = { success: false, message };
    if (errors?.length) body.errors = errors;
    res.status(status).json(body);
  }

  private normalise(exception: unknown): { status: number; message: string; errors?: FieldError[] } {
    if (exception instanceof ValidationFailedException) {
      return { status: 400, message: 'Validation failed', errors: exception.errors };
    }
    if (exception instanceof ThrottlerException) {
      return { status: 429, message: 'Too many requests. Please slow down and try again shortly.' };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const r = exception.getResponse();
      let message = exception.message;
      if (typeof r === 'string') message = r;
      else if (r && typeof r === 'object' && 'message' in r) {
        const m = (r as { message: unknown }).message;
        message = Array.isArray(m) ? m.join(', ') : String(m);
      }
      return { status, message };
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') return { status: 409, message: 'A record with these details already exists' };
      if (exception.code === 'P2025') return { status: 404, message: 'Record not found' };
      if (exception.code === 'P2003') return { status: 409, message: 'This record is referenced by other data' };
    }
    // Errors raised by Express middleware (body-parser: too large / malformed JSON) carry an HTTP status.
    const e = exception as { status?: number; type?: string } | null;
    if (e && typeof e.status === 'number' && e.status >= 400 && e.status < 500) {
      if (e.status === 413) return { status: 413, message: 'Request body is too large' };
      return { status: e.status, message: e.type === 'entity.parse.failed' ? 'Malformed request body' : 'Bad request' };
    }
    // Never leak internals (SQL, stack traces, credentials) in production.
    const detail = !this.isProd && exception instanceof Error ? `: ${exception.message}` : '';
    return { status: 500, message: `Internal server error${detail}` };
  }
}
