import { Global, Module } from '@nestjs/common';

import { Paginator } from './pagination.ts';

/** What controllers of every module use. */
@Global()
@Module({ providers: [Paginator], exports: [Paginator] })
export class HttpModule {}
