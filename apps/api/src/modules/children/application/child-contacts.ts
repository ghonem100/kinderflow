/** Whom to tell about a child, and what to call everyone. For the worker. */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import type { Bilingual } from '../../../shared-kernel/mail/mail-templates.ts';

export interface GuardianContact {
  readonly fullName: string;
  readonly email: string | null;
  readonly isPrimary: boolean;
  /** Null without an account that works. */
  readonly userId: string | null;
  /** Their own choice, else the nursery's. */
  readonly locale: string | null;
}
export interface ChildContacts {
  readonly child: Bilingual;
  readonly nursery: Bilingual;
  /** Of the nursery, for whoever has not chosen a language. */
  readonly locale: string | null;
  readonly guardians: readonly GuardianContact[];
}

/** Too many wrong passwords lock an account for minutes, not for good. */
const hasAccount = (user: { status: string; deletedAt: Date | null }) =>
  ['ACTIVE', 'LOCKED'].includes(user.status) && user.deletedAt === null;

@Injectable()
export class ChildContactList {
  constructor(private readonly prisma: PrismaService) {}

  /** Inside a unit of work. */
  async of(tenantId: string, childId: string): Promise<ChildContacts> {
    const db = this.prisma.client;
    const child = await db.child.findFirstOrThrow({
      where: { id: childId },
      select: { nameAr: true, nameEn: true },
    });
    const links = await db.childGuardian.findMany({
      where: { childId, guardian: { deletedAt: null } },
      select: {
        isPrimary: true,
        guardian: {
          select: {
            fullName: true,
            email: true,
            user: { select: { id: true, locale: true, status: true, deletedAt: true } },
          },
        },
      },
      orderBy: { id: 'asc' },
    });
    const nursery = await db.organization.findFirstOrThrow({
      where: { id: tenantId },
      select: { nameAr: true, nameEn: true, settings: { select: { locale: true } } },
    });
    const locale = nursery.settings?.locale ?? null;
    return {
      child: { ar: child.nameAr, en: child.nameEn },
      nursery: { ar: nursery.nameAr, en: nursery.nameEn },
      locale,
      guardians: links.map(({ isPrimary, guardian: { fullName, email, user } }) => ({
        fullName,
        email,
        isPrimary,
        userId: user && hasAccount(user) ? user.id : null,
        locale: user?.locale ?? locale,
      })),
    };
  }
}
