import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';

import { S3Probe } from '../storage/s3-probe.ts';
import { HealthController } from './health.controller.ts';

@Module({
  // Terminus' own logger is off: the controller logs failures itself, through
  // pino and with redaction, instead of Terminus printing raw error objects.
  imports: [TerminusModule.forRoot({ logger: false })],
  controllers: [HealthController],
  providers: [S3Probe],
})
export class HealthModule {}
