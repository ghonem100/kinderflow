import { Global, Module } from '@nestjs/common';

import { Idempotency } from './idempotency.ts';
import { Paginator } from './pagination.ts';
import { SignedTokens } from './signed-tokens.ts';

/** What controllers of every module use. */
@Global()
@Module({
  providers: [Idempotency, Paginator, SignedTokens],
  exports: [Idempotency, Paginator, SignedTokens],
})
export class HttpModule {}
