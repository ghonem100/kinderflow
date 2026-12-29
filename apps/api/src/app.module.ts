import { Module, type DynamicModule, type Type } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, DiscoveryModule } from '@nestjs/core';

import { ActivitiesModule } from './modules/activities/index.ts';
import { AiModule } from './modules/ai/index.ts';
import { AnalyticsModule } from './modules/analytics/index.ts';
import { AttendanceModule } from './modules/attendance/index.ts';
import { AuditLogModule } from './modules/audit/index.ts';
import { BillingModule } from './modules/billing/index.ts';
import { ChildrenModule } from './modules/children/index.ts';
import { CommunicationModule } from './modules/communication/index.ts';
import { GrantScopeResolver, IamModule, SessionPrincipalResolver } from './modules/iam/index.ts';
import { MediaModule } from './modules/media/index.ts';
import { OnboardingModule } from './modules/onboarding/index.ts';
import { PlatformModule } from './modules/platform/index.ts';
import { StaffModule } from './modules/staff/index.ts';
import { TenancyModule } from './modules/tenancy/index.ts';
import { AuditContextInterceptor } from './shared-kernel/audit/audit-context.interceptor.ts';
import { AuditModule } from './shared-kernel/audit/audit.module.ts';
import { AuthModule, type AuthModuleOptions } from './shared-kernel/auth/auth.module.ts';
import type { AppConfig } from './shared-kernel/config/config.schema.ts';
import { ConfigModule } from './shared-kernel/config/config.module.ts';
import { CryptoModule } from './shared-kernel/crypto/field-cipher.ts';
import { DatabaseModule } from './shared-kernel/database/database.module.ts';
import { ProblemDetailsFilter } from './shared-kernel/errors/problem-details.filter.ts';
import { HealthModule } from './shared-kernel/health/health.module.ts';
import { HttpModule } from './shared-kernel/http/http.module.ts';
import { LoggingModule, type LoggingOptions } from './shared-kernel/logging/logging.module.ts';
import { MailModule } from './shared-kernel/mail/mail.module.ts';
import { OutboxModule } from './shared-kernel/outbox/outbox.module.ts';
import { StorageModule } from './shared-kernel/storage/object-store.ts';
import { RedisModule } from './shared-kernel/redis/redis.module.ts';

export interface AppModuleOptions {
  readonly config: AppConfig;
  readonly logging?: LoggingOptions;
  readonly auth?: AuthModuleOptions;
  /** Tests mount fixture controllers; production passes none. */
  readonly extraModules?: readonly Type<unknown>[];
}

/**
 * Root module. Cross-cutting concerns are wired here in the order Sprint 0
 * Guide §4 lists them; bounded-context modules (`src/modules/*`) are added as
 * each one gets its first endpoint.
 */
@Module({})
export class AppModule {
  static forRoot(options: AppModuleOptions): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(options.config),
        LoggingModule.forRoot(options.config, options.logging),
        DiscoveryModule,
        DatabaseModule,
        RedisModule,
        StorageModule,
        HttpModule,
        IamModule,
        AuthModule.forRoot(
          options.auth ?? {
            imports: [IamModule],
            principalResolver: SessionPrincipalResolver,
            scopeResolver: GrantScopeResolver,
          },
        ),
        AuditModule,
        CryptoModule,
        OutboxModule,
        TenancyModule,
        MediaModule,
        ChildrenModule,
        CommunicationModule,
        AttendanceModule,
        ActivitiesModule,
        AiModule,
        BillingModule,
        AnalyticsModule,
        StaffModule,
        OnboardingModule,
        PlatformModule,
        AuditLogModule,
        MailModule,
        HealthModule,
        ...(options.extraModules ?? []),
      ],
      providers: [
        { provide: APP_FILTER, useClass: ProblemDetailsFilter },
        { provide: APP_INTERCEPTOR, useClass: AuditContextInterceptor },
      ],
    };
  }
}
