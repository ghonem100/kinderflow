/** What is wrong with a workbook in this nursery: its branches, classrooms, seats and plans. */
import { ageInMonths } from '../../children/index.ts';
import { dayOf } from '../../../shared-kernel/time/calendar.ts';
import { wordKey } from './cells.ts';
import type { Family, Problem, ReadPlan } from './read.ts';

export interface PlaceNames {
  readonly nameAr: string;
  readonly nameEn: string;
}
export interface KnownBranch extends PlaceNames {
  readonly id: string;
  readonly today: Date;
  readonly classrooms: readonly KnownClassroom[];
}
export interface KnownClassroom extends PlaceNames {
  readonly id: string;
  readonly status: string;
  readonly capacity: number;
  readonly ageMinMonths: number;
  readonly ageMaxMonths: number;
  /** How many children sit in it. */
  readonly seated: number;
}
export interface Placed {
  readonly family: Family;
  readonly branchId: string;
  readonly classroomId: string | null;
}

const EARLIEST_BIRTH = '2000-01-01';

const named = <T extends PlaceNames>(places: readonly T[], name: string): T | undefined =>
  places.find(({ nameAr, nameEn }) => [nameAr, nameEn].some((it) => wordKey(it) === wordKey(name)));

/** The place of each family. Without one that fits it is missing, and `problems` says why. */
export function place(
  families: readonly Family[],
  branches: readonly KnownBranch[],
  problems: Problem[],
): Placed[] {
  const taken = new Map<string, number>();
  return families.flatMap((family): Placed[] => {
    const { row, branch: branchName, classroom: roomName, dateOfBirth } = family;
    const problem = (column: string, code: Problem['code']): [] => {
      problems.push({ level: 'error', sheet: 'children', row, column, code });
      return [];
    };
    const only = branches.length === 1 ? branches[0] : undefined;
    if (branchName === '' && !only) return problem('branch', 'branch_needed');
    const branch = branchName === '' ? only : named(branches, branchName);
    if (!branch) return problem('branch', 'unknown_branch');
    if (dateOfBirth === '') return [];
    const born = dayOf(dateOfBirth);
    if (dateOfBirth < EARLIEST_BIRTH || born > branch.today)
      return problem('date_of_birth', 'bad_date');
    if (roomName === '') return [{ family, branchId: branch.id, classroomId: null }];

    const room = named(branch.classrooms, roomName);
    if (!room) return problem('classroom', 'unknown_classroom');
    if (room.status !== 'ACTIVE') return problem('classroom', 'classroom_closed');
    const age = ageInMonths(born, branch.today);
    if (age < room.ageMinMonths || age > room.ageMaxMonths)
      return problem('classroom', 'age_outside');
    const seats = (taken.get(room.id) ?? room.seated) + 1;
    if (seats > room.capacity) return problem('classroom', 'classroom_full');
    taken.set(room.id, seats);
    return [{ family, branchId: branch.id, classroomId: room.id }];
  });
}

export const planKey = (name: string): string => wordKey(name);

/** Every plan that a child has must be in the file or in the nursery. `known`: keys. */
export function checkPlans(
  families: readonly Family[],
  plans: readonly ReadPlan[],
  known: ReadonlySet<string>,
  problems: Problem[],
): void {
  const inFile = new Set(plans.flatMap(({ name }) => [planKey(name.ar), planKey(name.en)]));
  for (const { row, fee } of families)
    if (fee && !inFile.has(planKey(fee.plan)) && !known.has(planKey(fee.plan)))
      problems.push({
        level: 'error',
        sheet: 'children',
        row,
        column: 'fee_plan',
        code: 'unknown_plan',
      });
}

const SHOWN = 500;

/** Errors first, then as the rows are in the file. */
export function report(problems: readonly Problem[]): {
  readonly problems: Problem[];
  readonly problem_count: number;
} {
  const rank = ({ level, sheet, row }: Problem): number =>
    (level === 'error' ? 0 : 1e9) + (sheet === 'fee_plans' ? 0 : 1e8) + (row ?? 0);
  return {
    problems: [...problems].sort((a, b) => rank(a) - rank(b)).slice(0, SHOWN),
    problem_count: problems.length,
  };
}
