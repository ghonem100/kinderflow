/**
 * Builds the configured HTTP application. Shared by `main.ts`, the OpenAPI
 * emitter and the tests, so all three exercise the same wiring — a test that
 * builds its own app proves nothing about the real one.
 */
import 'reflect-metadata';

import type { IncomingMessage } from 'node:http';

import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { Logger } from 'nestjs-pino';

import { AppModule, type AppModuleOptions } from './app.module.ts';
import { createValidationPipe } from './shared-kernel/http/validation.pipe.ts';
import { API_PREFIX } from './shared-kernel/openapi/swagger.ts';
import { assertRoutesDeclareContracts } from './shared-kernel/openapi/route-assertion.ts';

const WORKBOOK_BODY = 2_850_000;
const WORKBOOK_PATH = /^\/api\/v1\/(children\/import|platform\/tenants\/[^/]+\/import-check)\/?$/;

const takesWorkbook = (req: IncomingMessage): boolean =>
  WORKBOOK_PATH.test((req.url ?? '').split('?')[0]!) &&
  /^application\/json\b/i.test(req.headers['content-type'] ?? '');

export async function createApp(options: AppModuleOptions): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(options), {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  app.flushLogs();

  app.setGlobalPrefix(API_PREFIX);
  app.useGlobalPipes(createValidationPipe());
  app.disable('x-powered-by');
  // Data for the web app, never a page: nothing of it may be framed, sniffed or cached.
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  // A workbook comes in the body, so its two routes take more than the usual 100 kB.
  app.useBodyParser('json', { limit: WORKBOOK_BODY, type: takesWorkbook });
  app.useBodyParser('json', {});
  app.set('trust proxy', options.config.http.trustedProxyHops);
  app.enableShutdownHooks();

  assertRoutesDeclareContracts(app);
  return app;
}
