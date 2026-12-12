import 'reflect-metadata';
import 'dotenv/config';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { installIdentityBoundary } from './identity/identity-boundary';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { serverAddress } from './common/server-address';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api/v1');
  app.enableCors({ origin: ['http://localhost:3000', 'http://127.0.0.1:3000', ...(process.env.WEB_ORIGIN?.split(',').map(origin => origin.trim()) ?? [])], credentials: false });
  installIdentityBoundary(app);
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
    exceptionFactory: (errors) => {
      const fields = Object.fromEntries(errors.map((error) => [
        error.property,
        Object.values(error.constraints ?? {}).join(' ')
      ]));
      return new BadRequestException({ message: 'Validation failed', fields });
    }
  }));
  app.useGlobalFilters(new HttpExceptionFilter());
  const { host, port } = serverAddress();
  app.enableShutdownHooks();
  await app.listen(port, host);
}

void bootstrap();
