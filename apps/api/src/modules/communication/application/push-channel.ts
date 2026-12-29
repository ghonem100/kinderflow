/**
 * Web push (KF-S5-NOTIF-001). The browser is told what kind of thing happened and which page
 * to open. It makes the text itself, and names no child on a locked phone.
 */
import { Inject, Injectable } from '@nestjs/common';
import { generateRequestDetails, type RequestDetails } from 'web-push';

import type { PushSubscription } from '../../../generated/prisma/client.ts';
import { APP_CONFIG, type AppConfig } from '../../../shared-kernel/config/config.schema.ts';
import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { isLocked, isPushService } from '../domain/notification.ts';
import type { Delivery, Outcome, OutsideChannel } from './channels.ts';

const TIMEOUT_MS = 10_000;
/** How long a push service keeps it for a phone that is off. */
const KEPT_S = 24 * 3600;

/** `LATER`: the service is busy or out of reach. `NEVER`: it does not take this one. */
type Answer = 'SENT' | 'GONE' | 'LATER' | 'NEVER';

@Injectable()
export class PushChannel implements OutsideChannel {
  readonly channel = 'PUSH';
  readonly perSecond: number;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
  ) {
    this.perSecond = config.push?.perSecond ?? 1;
  }

  /** It is sent when one device of the person took it. */
  async send({ tenantId, type, category, person, path }: Delivery): Promise<Outcome> {
    const devices = await this.prisma.unitOfWork(tenantId, () =>
      this.prisma.client.pushSubscription.findMany({ where: { userId: person.id } }),
    );
    const payload = JSON.stringify({ type, url: path });
    const answers = await Promise.all(
      devices.map((device) => this.post(device, payload, isLocked(category))),
    );
    // The browser unsubscribed, or was removed.
    const gone = devices.filter((_, i) => answers[i] === 'GONE').map(({ id }) => id);
    if (gone.length > 0)
      await this.prisma.unitOfWork(tenantId, () =>
        this.prisma.client.pushSubscription.deleteMany({ where: { id: { in: gone } } }),
      );
    if (answers.includes('SENT')) return 'SENT';
    if (answers.includes('LATER')) throw new Error('no push service took the notification');
    return 'UNREACHABLE';
  }

  private async post(
    { endpoint, p256dh, auth }: PushSubscription,
    payload: string,
    isUrgent: boolean,
  ): Promise<Answer> {
    const { push } = this.config;
    if (push === null || !isPushService(endpoint)) return 'NEVER';
    let request: RequestDetails;
    try {
      request = generateRequestDetails({ endpoint, keys: { p256dh, auth } }, payload, {
        vapidDetails: push,
        TTL: KEPT_S,
        urgency: isUrgent ? 'high' : 'normal',
      });
    } catch {
      // The browser gave a key that is none.
      return 'GONE';
    }
    const res = await fetch(endpoint, {
      method: request.method,
      headers: request.headers as Record<string, string>,
      body: new Uint8Array(request.body ?? []),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch(() => null);
    await res?.body?.cancel();
    if (res === null || res.status === 429 || res.status >= 500) return 'LATER';
    if (res.ok) return 'SENT';
    return res.status === 404 || res.status === 410 ? 'GONE' : 'NEVER';
  }
}
