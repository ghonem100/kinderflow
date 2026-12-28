/** What to call the users of this nursery, whatever became of their accounts. */
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';

@Injectable()
export class UserNames {
  constructor(private readonly prisma: PrismaService) {}

  /** Inside a unit of work. An id that names nobody here is left out. */
  async of(ids: Iterable<string>): Promise<ReadonlyMap<string, string>> {
    const users = await this.prisma.client.user.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, fullName: true },
    });
    return new Map(users.map(({ id, fullName }) => [id, fullName]));
  }
}
