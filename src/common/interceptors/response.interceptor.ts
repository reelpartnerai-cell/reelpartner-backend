import { CallHandler, ExecutionContext, Injectable, NestInterceptor, StreamableFile } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { map, Observable } from 'rxjs';
import { RAW_RESPONSE_KEY, RESPONSE_MESSAGE_KEY } from '../decorators';
import { Paginated } from '../interfaces/paginated';

/** Wraps every successful response in the standard { success, message, data, meta } envelope. */
@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(RAW_RESPONSE_KEY, targets)) return next.handle();
    const message = this.reflector.getAllAndOverride<string | undefined>(RESPONSE_MESSAGE_KEY, targets) ?? 'OK';

    return next.handle().pipe(
      map((result: unknown) => {
        if (result instanceof StreamableFile) return result;
        if (result instanceof Paginated) return { success: true, message, data: result.items, meta: result.meta };
        if (result === undefined || result === null) return { success: true, message };
        return { success: true, message, data: result };
      }),
    );
  }
}
