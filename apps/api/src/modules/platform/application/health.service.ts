/** What the health page of the platform shows (KF-S7-PLAT-004). Counts, never contents. */
import { Injectable } from '@nestjs/common';
import type { components } from '@kf/contracts';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { TenantTraffic, type Traffic } from '../../../shared-kernel/http/tenant-traffic.ts';
import { QUEUE_NAMES } from '../../../shared-kernel/queue/queue-names.ts';
import { QueueRegistry } from '../../../shared-kernel/queue/queue.registry.ts';
import { HEARTBEAT_KEY } from '../../../shared-kernel/queue/system-heartbeat.ts';
import { RedisHealth } from '../../../shared-kernel/redis/redis.module.ts';
import { S3Probe } from '../../../shared-kernel/storage/s3-probe.ts';
import { TenantRegistry, type Tenant } from '../../tenancy/index.ts';
import { TenantStates, type TenantState } from './tenant-state.ts';

type Health = components['schemas']['PlatformHealth'];
export interface TenantHealth {
  readonly id: string;
  readonly tenant: Tenant;
  readonly state: TenantState;
  readonly traffic: Traffic;
}

/** Each holds a connection of the pool that nurseries use as well. */
const AT_ONCE = 4;

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisHealth,
    private readonly storage: S3Probe,
    private readonly queues: QueueRegistry,
    private readonly registry: TenantRegistry,
    private readonly states: TenantStates,
    private readonly traffic: TenantTraffic,
  ) {}

  async services(): Promise<Health['services']> {
    const probes = {
      postgres: () => this.prisma.ping(),
      redis: () => this.redis.ping(),
      storage: () => this.storage.ping(),
      worker: async () => {
        if ((await this.queues.connection().exists(HEARTBEAT_KEY)) === 0)
          throw new Error('no heartbeat');
      },
    };
    return Promise.all(
      Object.entries(probes).map(async ([name, probe]) => ({
        name: name as keyof typeof probes,
        up: await probe().then(
          () => true,
          () => false,
        ),
      })),
    );
  }

  queueCounts(): Promise<Health['queues']> {
    return Promise.all(
      QUEUE_NAMES.map(async (name) => {
        const [now, dead] = await Promise.all([
          this.queues.queue(name).getJobCounts('waiting', 'prioritized', 'active', 'delayed'),
          this.queues.deadLetterQueue(name).getJobCounts('waiting'),
        ]);
        return {
          name,
          waiting: (now['waiting'] ?? 0) + (now['prioritized'] ?? 0),
          active: now['active'] ?? 0,
          delayed: now['delayed'] ?? 0,
          dead: dead['waiting'] ?? 0,
        };
      }),
    );
  }

  async tenants(keyset: Keyset): Promise<TenantHealth[]> {
    const tenants = await this.prisma.unitOfWork(null, () => this.registry.list(undefined, keyset));
    const traffic = await this.traffic.last24h(tenants.map(({ id }) => id));
    const states: TenantState[] = [];
    for (let i = 0; i < tenants.length; i += AT_ONCE)
      states.push(
        ...(await Promise.all(tenants.slice(i, i + AT_ONCE).map(({ id }) => this.states.of(id)))),
      );
    return tenants.map((tenant, i) => ({
      id: tenant.id,
      tenant,
      state: states[i]!,
      traffic: traffic[i]!,
    }));
  }
}
