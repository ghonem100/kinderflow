/** Works out the daily figures of a branch. Each module counts its own records. */
import { Injectable } from '@nestjs/common';

import { spansOf } from '../../../shared-kernel/time/calendar.ts';
import { ReportFacts } from '../../activities/index.ts';
import { AttendanceFacts } from '../../attendance/index.ts';
import { MoneyFacts } from '../../billing/index.ts';
import { CareFacts } from '../../children/index.ts';
import { IncidentFacts } from '../../communication/index.ts';
import { PlaceFacts } from '../../tenancy/index.ts';
import type { Figures } from './figures.ts';

export interface FigureBranch {
  readonly id: string;
  readonly timezone: string;
}

@Injectable()
export class FigureReader {
  constructor(
    private readonly care: CareFacts,
    private readonly places: PlaceFacts,
    private readonly attendance: AttendanceFacts,
    private readonly reports: ReportFacts,
    private readonly incidents: IncidentFacts,
    private readonly money: MoneyFacts,
  ) {}

  /** In a unit of work. The dates follow each other. */
  async of(
    { id, timezone }: FigureBranch,
    dates: readonly string[],
  ): Promise<ReadonlyMap<string, Figures>> {
    const spans = spansOf(timezone, dates);
    const enrolled = await this.care.enrolled(id, spans);
    const capacity = await this.places.capacity(id, spans);
    const present = await this.attendance.present(id, dates);
    const reports = await this.reports.counts(id, dates);
    const incidents = await this.incidents.happened(id, spans);
    const money = await this.money.of(id, dates);
    return new Map(
      dates.map((date) => {
        const { issued, credited, collected, cycle, previousCycle, open } = money.get(date)!;
        const figures: Figures = {
          enrolled: enrolled.get(date) ?? 0,
          capacity: capacity.get(date) ?? 0,
          present: present.get(date) ?? 0,
          reportsPublished: reports.get(date)?.published ?? 0,
          reportsOpened: reports.get(date)?.openedSameDay ?? 0,
          incidents: incidents.get(date) ?? 0,
          issuedMinor: issued,
          creditedMinor: credited,
          collectedMinor: collected,
          cycleBilledMinor: cycle.billed,
          cyclePaidMinor: cycle.paid,
          previousBilledMinor: previousCycle.billed,
          previousPaidMinor: previousCycle.paid,
          notDueMinor: open.not_due.balance,
          days1To30Minor: open.days_1_30.balance,
          days31To60Minor: open.days_31_60.balance,
          days61To90Minor: open.days_61_90.balance,
          daysOver90Minor: open.days_over_90.balance,
          notDueCount: open.not_due.invoices,
          days1To30Count: open.days_1_30.invoices,
          days31To60Count: open.days_31_60.invoices,
          days61To90Count: open.days_61_90.invoices,
          daysOver90Count: open.days_over_90.invoices,
        };
        return [date, figures];
      }),
    );
  }
}
