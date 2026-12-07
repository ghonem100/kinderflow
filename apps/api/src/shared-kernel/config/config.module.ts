import { Global, Module, type DynamicModule } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from './config.schema.ts';

/**
 * Provides the already-validated `AppConfig`. Validation happens BEFORE Nest is
 * constructed (`main.ts`), so a bad environment exits without opening a single
 * connection — the module only hands the frozen result to DI.
 */
@Global()
@Module({})
export class ConfigModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: ConfigModule,
      providers: [{ provide: APP_CONFIG, useValue: config }],
      exports: [APP_CONFIG],
    };
  }
}
