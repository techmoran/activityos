import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { databaseConflict } from './database-conflict';
import { Request, Response } from 'express';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);
  catch(exception: unknown, host: ArgumentsHost): void {
    exception = exception instanceof HttpException ? exception : databaseConflict(exception) ?? exception;
    if (!(exception instanceof HttpException)) this.logger.error('Unhandled request failure', exception instanceof Error ? exception.stack : String(exception));
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request>();
    const status = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const raw = exception instanceof HttpException ? exception.getResponse() : 'Internal server error';
    const message = typeof raw === 'string' ? raw : Array.isArray((raw as { message?: unknown }).message)
      ? ((raw as { message: string[] }).message).join(', ')
      : (raw as { message?: string }).message ?? 'Request failed';
    const fields = typeof raw === 'object' && raw !== null && 'fields' in raw
      ? (raw as { fields?: Record<string, string> }).fields
      : undefined;
    const code = status === HttpStatus.SERVICE_UNAVAILABLE ? 'SERVICE_UNAVAILABLE'
      : status === HttpStatus.BAD_REQUEST ? 'VALIDATION_ERROR'
        : status === HttpStatus.NOT_FOUND ? 'NOT_FOUND'
          : status >= 500 ? 'INTERNAL_ERROR' : `HTTP_${status}`;
    response.status(status).json({
      error: {
        code,
        message,
        ...(fields ? { fields } : {}),
        ...(typeof raw === 'object' && raw !== null && 'reasonCode' in raw && typeof raw.reasonCode === 'string' ? { reasonCode: raw.reasonCode } : {}),
        ...(typeof raw === 'object' && raw !== null && 'reasonCode' in raw && raw.reasonCode === 'SCHEDULING_CONFLICT' && 'conflicts' in raw && Array.isArray(raw.conflicts) ? { conflicts: raw.conflicts.slice(0,100), checkedWindowDays: 56 } : {}),
        path: request.url,
        timestamp: new Date().toISOString()
      }
    });
  }
}
