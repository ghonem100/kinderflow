/**
 * Builds the configured HTTP application. Shared by `main.ts`, the OpenAPI
 * emitter and the tests, so all three exercise the same wiring — a test that
 * builds its own app proves nothing about the real one.
 */
import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';

import { AppModule, type AppModuleOptions } from './app.module.ts';
import { createValidationPipe } from './shared-kernel/http/validation.pipe.ts';
import { API_PREFIX } from './shared-kernel/openapi/swagger.ts';
import { assertRoutesDeclareContracts } from './shared-kernel/openapi/route-assertion.ts';

export async function createApp(options: AppModuleOptions): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(options), {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  app.flushLogs();

  app.setGlobalPrefix(API_PREFIX);
  app.useGlobalPipes(createValidationPipe());
  app.disable('x-powered-by');
  app.set('trust proxy', options.config.http.trustedProxyHops);
  app.enableShutdownHooks();

  assertRoutesDeclareContracts(app);
  return app;
}
