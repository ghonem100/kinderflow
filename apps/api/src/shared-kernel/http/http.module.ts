import { Global, Module } from '@nestjs/common';

import { Idempotency } from './idempotency.ts';
import { Paginator } from './pagination.ts';

/** What controllers of every module use. */
@Global()
@Module({ providers: [Idempotency, Paginator], exports: [Idempotency, Paginator] })
export class HttpModule {}
