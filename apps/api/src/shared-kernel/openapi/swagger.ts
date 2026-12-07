/**
 * OpenAPI emission (KF-S0-API-001 requirement 6; API Contract §8).
 *
 * The spec in `@kf/contracts` is AUTHORED; this one is GENERATED from the
 * decorators. They are not two sources of truth — the generated one exists to
 * be diffed against the authored one (`contract-diff.ts`), and a divergence
 * fails `openapi:check`.
 */
import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';

export const API_PREFIX = 'api/v1';

export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setOpenAPIVersion('3.1.0')
    .setTitle('KinderFlow API')
    .setVersion('0.1.0')
    .addServer(`/${API_PREFIX}`)
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'bearerJwt')
    .addSecurityRequirements('bearerJwt')
    .build();
  return SwaggerModule.createDocument(app, config, {
    // Paths are emitted relative to the server URL, as the authored spec writes them.
    ignoreGlobalPrefix: true,
  });
}
