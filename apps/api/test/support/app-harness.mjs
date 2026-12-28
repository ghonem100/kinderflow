/**
 * Test harness for KF-S0-API-001: builds the REAL app (`dist/bootstrap.js`)
 * with captured logs and, where a test needs them, fixture controllers.
 *
 * Fixtures are plain classes decorated with `Reflect.decorate`, because the
 * suite is `.mjs` (no decorator syntax) — the same pattern the TS compiler
 * emits, so what Nest sees is identical to a decorated `.ts` controller.
 */
import 'reflect-metadata';

import { Writable } from 'node:stream';

import { Body, Controller, Get, Module, Post } from '@nestjs/common';
import { IsInt, IsString, Max, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

import { createApp } from '../../dist/bootstrap.js';
import { ApiContract } from '../../dist/shared-kernel/auth/api-contract.decorator.js';
import { AppError } from '../../dist/shared-kernel/errors/app-error.js';
import { loadConfig } from '../../dist/shared-kernel/config/config.schema.js';

/** Syntactically valid, never connected (every client is lazy). */
export const OFFLINE_ENV = Object.freeze({
  NODE_ENV: 'test',
  KF_LOG_LEVEL: 'info',
  KF_DATABASE_URL: 'postgresql://kf_api:placeholder@127.0.0.1:1/none',
  KF_REDIS_URL: 'redis://127.0.0.1:1',
  KF_S3_ENDPOINT: 'http://127.0.0.1:1',
  KF_S3_REGION: 'us-east-1',
  KF_S3_ACCESS_KEY_ID: 'placeholder',
  KF_S3_SECRET_ACCESS_KEY: 'placeholder',
  KF_S3_BUCKET_MEDIA: 'kf-media',
  KF_HEALTH_TIMEOUT_MS: '500',
});

/** Collects pino's JSON lines. */
export function captureLogs() {
  const lines = [];
  const stream = new Writable({
    write(chunk, _enc, done) {
      for (const line of chunk.toString().split('\n'))
        if (line.trim()) lines.push(JSON.parse(line));
      done();
    },
  });
  return { stream, lines };
}

export const decorate = (decorators, target, key) =>
  Reflect.decorate(
    decorators,
    target,
    key,
    key ? Object.getOwnPropertyDescriptor(target, key) : undefined,
  );

// --- fixture DTOs -----------------------------------------------------------
export class ChildNameDto {}
decorate([IsString(), MinLength(2)], ChildNameDto.prototype, 'first');

export class CreateThingDto {}
decorate([IsString(), MinLength(3)], CreateThingDto.prototype, 'title');
decorate([IsInt(), Max(10)], CreateThingDto.prototype, 'count');
decorate([ValidateNested(), Type(() => ChildNameDto)], CreateThingDto.prototype, 'child');

// --- fixture controller -----------------------------------------------------
const contract = (operationId, permission) => ({
  operationId,
  permission,
  rateLimitTier: 'RL-B',
  auditEvents: [],
  idempotency: 'optional',
  ...(permission.includes(':') ? { scope: 'tenant' } : {}),
});

export class FixtureController {
  boom() {
    // A message with something secret-looking in it: must never reach a client.
    throw new Error('connect ECONNREFUSED password=hunter2 at internal.db:5432');
  }
  conflict() {
    throw new AppError('VERSION_CONFLICT', { detail: 'The record changed since you read it.' });
  }
  create(body) {
    return { data: { title: body.title, extra: body.extra ?? null } };
  }
  guarded() {
    return { data: { ok: true } };
  }
}
decorate(
  [Get('boom'), ApiContract(contract('fixtureBoom', 'public'))],
  FixtureController.prototype,
  'boom',
);
decorate(
  [Get('conflict'), ApiContract(contract('fixtureConflict', 'public'))],
  FixtureController.prototype,
  'conflict',
);
decorate(
  [
    Post('things'),
    ApiContract(contract('fixtureCreate', 'public')),
    Reflect.metadata('design:paramtypes', [CreateThingDto]),
  ],
  FixtureController.prototype,
  'create',
);
Body()(FixtureController.prototype, 'create', 0);
decorate(
  [Get('guarded'), ApiContract(contract('fixtureGuarded', 'child:read'))],
  FixtureController.prototype,
  'guarded',
);
decorate([Controller('fixture')], FixtureController);

export class FixtureModule {}
decorate([Module({ controllers: [FixtureController] })], FixtureModule);

// --- a controller that forgot @ApiContract -----------------------------------
export class UndeclaredController {
  oops() {
    return 'unguarded';
  }
}
decorate([Get('oops')], UndeclaredController.prototype, 'oops');
decorate([Controller('undeclared')], UndeclaredController);
export class UndeclaredModule {}
decorate([Module({ controllers: [UndeclaredController] })], UndeclaredModule);

/** A module with one GET route that declares `spec`. */
export function moduleDeclaring(spec) {
  class DeclaringController {
    route() {
      return 'ok';
    }
  }
  decorate([Get('route'), ApiContract(spec)], DeclaringController.prototype, 'route');
  decorate([Controller('declaring')], DeclaringController);
  class DeclaringModule {}
  decorate([Module({ controllers: [DeclaringController] })], DeclaringModule);
  return DeclaringModule;
}

// --- fake principal: `x-test-principal: {"userId":…,"tenantId":…,"permissions":[…],"scope":bool}`
export class HeaderPrincipalResolver {
  resolve(req) {
    const raw = req.headers['x-test-principal'];
    if (!raw) return null;
    const p = JSON.parse(raw);
    return {
      userId: p.userId,
      tenantId: p.tenantId,
      permissions: new Set(p.permissions ?? []),
      scope: p.scope,
    };
  }
}
export class HeaderScopeResolver {
  scopes(principal) {
    return principal.scope === false ? [] : [{ level: 'tenant' }];
  }
}

/**
 * NOTE: nestjs-pino keeps ONE pino-http instance per process (its
 * `rootLogger.js`), so only the FIRST app built in a process writes to its
 * `destination`. Production runs one app per process. Tests that assert on log
 * lines therefore share a single app per test file.
 */
export async function startApp({
  env = OFFLINE_ENV,
  extraModules = [],
  auth,
  logs = captureLogs(),
} = {}) {
  const app = await createApp({
    config: loadConfig(env),
    logging: { destination: logs.stream },
    extraModules,
    ...(auth ? { auth } : {}),
  });
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address();
  return { app, logs, base: `http://127.0.0.1:${port}/api/v1` };
}
