import {
  Global,
  Module,
  type DynamicModule,
  type ModuleMetadata,
  type Provider,
  type Type,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import { RateLimiter } from '../http/rate-limiter.ts';
import { GUARD_PIPELINE } from './guards.ts';
import {
  AllowAllScopeResolver,
  NoPrincipalResolver,
  PrincipalResolver,
  ScopeResolver,
} from './principal.ts';

export interface AuthModuleOptions {
  /** Defaults to `NoPrincipalResolver` (nobody authenticated). */
  readonly principalResolver?: Type<PrincipalResolver>;
  readonly scopeResolver?: Type<ScopeResolver>;
  /** When given, one of these modules exports the principal resolver. */
  readonly imports?: ModuleMetadata['imports'];
}

/**
 * Registers the guard pipeline globally. Nest runs `APP_GUARD` providers in
 * registration order, which is why the providers are spread from the single
 * ordered `GUARD_PIPELINE` list rather than listed by hand.
 */
@Global()
@Module({})
export class AuthModule {
  static forRoot(options: AuthModuleOptions = {}): DynamicModule {
    const guards: Provider[] = GUARD_PIPELINE.map((guard) => ({
      provide: APP_GUARD,
      useClass: guard,
    }));
    return {
      module: AuthModule,
      imports: options.imports ?? [],
      providers: [
        RateLimiter,
        options.principalResolver && options.imports
          ? { provide: PrincipalResolver, useExisting: options.principalResolver }
          : {
              provide: PrincipalResolver,
              useClass: options.principalResolver ?? NoPrincipalResolver,
            },
        { provide: ScopeResolver, useClass: options.scopeResolver ?? AllowAllScopeResolver },
        ...guards,
      ],
      exports: [PrincipalResolver, ScopeResolver],
    };
  }
}
