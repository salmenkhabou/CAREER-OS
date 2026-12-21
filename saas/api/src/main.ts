import 'reflect-metadata';
import 'dotenv/config';
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response, NextFunction } from 'express';
import { AppModule } from './app.module';
import { Prisma } from './generated/prisma/client';
import { origin } from './security';

@Catch()
class ApiErrors implements ExceptionFilter {
  catch(err: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    if (response.headersSent) return;
    if (err instanceof HttpException) {
      return response.status(err.getStatus()).json({ message: err.message });
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === 'P2025') return response.status(404).json({ message: 'Record not found.' });
      if (err.code === 'P2002') return response.status(409).json({ message: 'Already registered.' });
    }
    // Never log a Prisma error with interpolated SQL, an API response or a user's CV.
    Logger.error(err instanceof Error ? err.name : 'Unexpected API error');
    return response.status(500).json({ message: 'Unable to complete this request.' });
  }
}

async function start() {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname);
  if (!local && !origin.startsWith('https://')) throw new Error('Public APP_ORIGIN requires HTTPS');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  app.setGlobalPrefix('api');
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY_HOPS === '1') app.set('trust proxy', 1);
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    next();
  });
  app.useBodyParser('json', { limit: '3mb' });
  app.useGlobalFilters(new ApiErrors());
  app.enableShutdownHooks();
  await app.listen(Number(process.env.API_PORT || '4000'), process.env.API_HOST || '127.0.0.1');
}
void start();
