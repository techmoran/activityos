import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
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
        path: request.url,
        timestamp: new Date().toISOString()
      }
    });
  }
}
