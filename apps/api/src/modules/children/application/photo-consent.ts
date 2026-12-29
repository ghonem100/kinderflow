/** What the families answered about photos (BR-19). Asked anew each time, never kept. */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import type { PhotoAnswers } from '../domain/photo-consent.ts';

const NO_ANSWER: PhotoAnswers = { internal: false, group: false };

@Injectable()
export class PhotoConsent {
  constructor(private readonly prisma: PrismaService) {}

  /** Inside a unit of work. No answer is a no. */
  async of(childIds: readonly string[]): Promise<(childId: string) => PhotoAnswers> {
    const granted = await this.prisma.client.consent.findMany({
      where: { childId: { in: [...new Set(childIds)] }, granted: true },
      select: { childId: true, consentType: true },
    });
    const has = new Set(granted.map(({ childId, consentType }) => `${childId} ${consentType}`));
    return (id) => ({
      internal: has.has(`${id} PHOTO_INTERNAL`),
      group: has.has(`${id} PHOTO_GROUP`),
    });
  }

  async require(
    childIds: readonly string[],
    rule: (first: PhotoAnswers, all: readonly PhotoAnswers[]) => boolean,
  ): Promise<void> {
    const all = childIds.map(await this.of(childIds));
    if (!rule(all[0] ?? NO_ANSWER, all)) throw new AppError('CONSENT_REQUIRED');
  }
}
