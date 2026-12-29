/** The branches and classrooms of a nursery, as a workbook is checked against them. */
import { Injectable } from '@nestjs/common';

import { todayIn } from '../../../shared-kernel/time/calendar.ts';
import { Places } from '../../tenancy/index.ts';
import type { KnownBranch } from '../domain/check.ts';

@Injectable()
export class NurseryPlaces {
  constructor(private readonly places: Places) {}

  /** Inside a unit of work. `seated`: how many children sit in each classroom. */
  async all(seated: ReadonlyMap<string, number>): Promise<KnownBranch[]> {
    const branches = await this.places.all();
    return branches.map(({ id, nameAr, nameEn, timezone, classrooms }) => ({
      id,
      nameAr,
      nameEn,
      today: todayIn(timezone),
      classrooms: classrooms.map((room) => ({ ...room, seated: seated.get(room.id) ?? 0 })),
    }));
  }
}
