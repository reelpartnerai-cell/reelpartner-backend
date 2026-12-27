import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable, tap } from 'rxjs';
import { redactUrl } from '../utils/redact';

/** One line per request. Bodies, headers and cookies are never logged; secrets in URLs are redacted. */
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const started = Date.now();
    const line = (status: number) =>
      `${req.method} ${redactUrl(req.originalUrl)} ${status} ${Date.now() - started}ms`;

    return next.handle().pipe(
      tap({
        next: () => this.logger.log(line(res.statusCode)),
        error: (err: { status?: number; getStatus?: () => number }) =>
          this.logger.warn(line(typeof err.getStatus === 'function' ? err.getStatus() : (err.status ?? 500))),
      }),
    );
  }
}
