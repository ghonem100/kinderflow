/**
 * A workbook as families and fee plans, and everything that is wrong with it by itself. What
 * takes the nursery to know, such as its classrooms, is checked afterwards (`check.ts`).
 */
import {
  MAX_IMPORT_ROWS,
  type components,
  type FeeComponentType,
  type FeePeriod,
  type GuardianRelationship,
} from '@kf/contracts';
import { z } from 'zod';

import {
  type CellValue,
  type SheetRow,
  type Workbook,
} from '../../../shared-kernel/files/workbook.ts';
import { choiceIn, dayIn, isBroken, phoneIn, piastresIn, textOf, wordKey } from './cells.ts';
import {
  ITEM_TYPES,
  PERIODS,
  RELATIONSHIPS,
  SHEETS,
  type ChildColumn,
  type Column,
  type PlanColumn,
  type SheetId,
} from './columns.ts';

export type Problem = components['schemas']['ImportProblem'];
type Code = Problem['code'];

export interface ReadGuardian {
  readonly full_name: string;
  readonly relationship: GuardianRelationship;
  readonly phone: string;
  readonly email: string | null;
}
export interface Family {
  readonly row: number;
  readonly name: { readonly ar: string; readonly en: string };
  readonly dateOfBirth: string;
  readonly branch: string;
  readonly classroom: string;
  /** The first one is the primary guardian. */
  readonly guardians: readonly ReadGuardian[];
  readonly allergies: string;
  readonly condition: string;
  readonly fee: { readonly plan: string; readonly startsOn: string } | null;
}
export interface ReadPlan {
  readonly row: number;
  readonly name: { readonly ar: string; readonly en: string };
  readonly components: {
    readonly name: { readonly ar: string; readonly en: string };
    readonly type: FeeComponentType;
    readonly amount_minor: number;
    readonly period: FeePeriod;
  }[];
}
export interface ReadWorkbook {
  readonly families: readonly Family[];
  readonly plans: readonly ReadPlan[];
  readonly problems: readonly Problem[];
}

const MAX_NAME = 200;
const MAX_COMPONENTS = 20;
/** Fee plans have few rows. */
const MAX_PLAN_ROWS = 500;
const email = z.email().max(320);

/** Reads the cells of one row and notes what is wrong with them. */
class RowReader<C extends string> {
  failed = false;

  constructor(
    private readonly sheet: SheetId,
    private readonly row: SheetRow,
    private readonly at: ReadonlyMap<C, number>,
    private readonly from1904: boolean,
    private readonly problems: Problem[],
  ) {}

  get number(): number {
    return this.row.number;
  }

  problem(column: C | null, code: Code, level: Problem['level'] = 'error'): void {
    this.problems.push({ level, sheet: this.sheet, row: this.row.number, column, code });
    if (level === 'error') this.failed = true;
  }

  has(column: C): boolean {
    return this.optional(column) !== '';
  }

  text(column: C, { required = false, max = MAX_NAME } = {}): string {
    const text = this.optional(column);
    if (required && text === '') this.problem(column, 'missing');
    if (text.length > max) this.problem(column, 'too_long');
    if (isBroken(text)) this.problem(column, 'bad_value');
    return text;
  }

  phone(column: C): string {
    return this.parsed(column, 'bad_phone', phoneIn) ?? '';
  }

  day(column: C): string {
    return this.parsed(column, 'bad_date', (value) => dayIn(value, this.from1904)) ?? '';
  }

  piastres(column: C): number {
    return this.parsed(column, 'bad_amount', piastresIn) ?? 0;
  }

  choice<T extends string>(column: C, words: Readonly<Record<T, readonly string[]>>): T {
    return this.parsed(column, 'bad_choice', (value) => choiceIn(value, words)) as T;
  }

  email(column: C): string | null {
    const text = this.optional(column).toLowerCase();
    if (text === '') return null;
    if (!email.safeParse(text).success) this.problem(column, 'bad_email');
    return text;
  }

  private value(column: C): CellValue | undefined {
    const index = this.at.get(column);
    return index === undefined ? undefined : this.row.cells.get(index);
  }

  private optional(column: C): string {
    return textOf(this.value(column));
  }

  private parsed<T>(column: C, code: Code, parse: (value: CellValue) => T | null): T | null {
    const value = this.value(column);
    if (value === undefined || textOf(value) === '') {
      this.problem(column, 'missing');
      return null;
    }
    const parsed = parse(value);
    if (parsed === null) this.problem(column, code);
    return parsed;
  }
}

/** The rows of a sheet under its headings, or null when it is not in the file. */
function open<C extends string>(
  book: Workbook,
  sheet: SheetId,
  maxRows: number,
  problems: Problem[],
): RowReader<C>[] | null {
  const { ar, en, columns } = SHEETS[sheet];
  const found = book.sheets.find(({ name }) =>
    [ar, en].some((it) => wordKey(it) === wordKey(name)),
  );
  if (!found) return null;
  const [head, ...rows] = found.read();
  const headings = new Map<string, number>();
  for (const [index, value] of head?.cells ?? []) {
    const key = wordKey(textOf(value));
    if (!headings.has(key)) headings.set(key, index);
  }
  const at = new Map<C, number>();
  let complete = true;
  for (const [id, column] of Object.entries(columns) as [C, Column][]) {
    const index = headings.get(wordKey(column.ar)) ?? headings.get(wordKey(column.en));
    if (index !== undefined) at.set(id, index);
    else if (column.required) {
      complete = false;
      problems.push({ level: 'error', sheet, row: 1, column: id, code: 'column_missing' });
    }
  }
  if (!complete) return [];
  // A row counts when one of our columns says something. Notes beside the table do not.
  const used = rows.filter((row) =>
    [...at.values()].some((index) => textOf(row.cells.get(index)) !== ''),
  );
  if (used.length > maxRows) {
    problems.push({ level: 'error', sheet, row: null, column: null, code: 'too_many_rows' });
    return [];
  }
  return used.map((row) => new RowReader(sheet, row, at, book.from1904, problems));
}

function guardianOf(
  row: RowReader<ChildColumn>,
  which: 'guardian1' | 'guardian2',
): ReadGuardian | null {
  const parts = ['name', 'relationship', 'phone', 'email'] as const;
  if (which === 'guardian2' && !parts.some((part) => row.has(`${which}_${part}`))) return null;
  return {
    full_name: row.text(`${which}_name`, { required: true }),
    relationship: row.choice(`${which}_relationship`, RELATIONSHIPS),
    phone: row.phone(`${which}_phone`),
    email: row.email(`${which}_email`),
  };
}

function familyOf(row: RowReader<ChildColumn>): Family {
  const ar = row.text('child_name_ar', { required: true });
  const first = guardianOf(row, 'guardian1');
  const second = guardianOf(row, 'guardian2');
  if (second && first && second.phone !== '' && second.phone === first.phone)
    row.problem('guardian2_phone', 'same_guardian_twice');
  const plan = row.text('fee_plan');
  if (plan === '' && row.has('fee_starts_on')) row.problem('fee_plan', 'missing');
  return {
    row: row.number,
    name: { ar, en: row.text('child_name_en') || ar },
    dateOfBirth: row.day('date_of_birth'),
    branch: row.text('branch'),
    classroom: row.text('classroom'),
    guardians: [first!, ...(second ? [second] : [])],
    allergies: row.text('allergies'),
    condition: row.text('condition'),
    fee: plan === '' ? null : { plan, startsOn: row.day('fee_starts_on') },
  };
}

/** The rows with the same plan name are the items of one plan. */
function plansOf(rows: readonly RowReader<PlanColumn>[]): ReadPlan[] {
  const plans = new Map<string, ReadPlan>();
  for (const row of rows) {
    const ar = row.text('plan_name_ar', { required: true });
    const en = row.text('plan_name_en');
    const itemAr = row.text('item_name_ar', { required: true });
    const component = {
      name: { ar: itemAr, en: row.text('item_name_en') || itemAr },
      type: row.choice('item_type', ITEM_TYPES),
      amount_minor: row.piastres('item_amount'),
      period: row.choice('item_period', PERIODS),
    };
    if (ar === '') continue;
    const plan = plans.get(wordKey(ar)) ?? {
      row: row.number,
      name: { ar, en: en || ar },
      components: [],
    };
    if (plan.components.length === MAX_COMPONENTS) row.problem(null, 'too_many_rows');
    plan.components.push(component);
    plans.set(wordKey(ar), plan);
  }
  return [...plans.values()];
}

/** A phone is one person: the same one with another name is a mistake in one of the rows. */
function checkPhones(families: readonly Family[], problems: Problem[]): void {
  const names = new Map<string, string>();
  for (const { row, guardians } of families)
    for (const [i, { phone, full_name: name }] of guardians.entries()) {
      if (phone === '' || name === '') continue;
      const known = names.get(phone);
      if (known === undefined) names.set(phone, wordKey(name));
      else if (known !== wordKey(name))
        problems.push({
          level: 'error',
          sheet: 'children',
          row,
          column: `guardian${i + 1}_phone`,
          code: 'phone_of_another',
        });
    }
}

/** Two children of the nursery with one name and one birthday are one child, twice. */
export const childKey = ({ name, dateOfBirth }: Pick<Family, 'name' | 'dateOfBirth'>): string =>
  `${wordKey(name.ar)}|${dateOfBirth}`;

function checkTwice(families: readonly Family[], problems: Problem[]): void {
  const seen = new Set<string>();
  for (const family of families) {
    if (family.name.ar === '' || family.dateOfBirth === '') continue;
    const key = childKey(family);
    if (seen.has(key))
      problems.push({
        level: 'error',
        sheet: 'children',
        row: family.row,
        column: 'child_name_ar',
        code: 'duplicate_child',
      });
    seen.add(key);
  }
}

export function readWorkbook(book: Workbook): ReadWorkbook {
  const problems: Problem[] = [];
  const children = open<ChildColumn>(book, 'children', MAX_IMPORT_ROWS, problems);
  const items = open<PlanColumn>(book, 'fee_plans', MAX_PLAN_ROWS, problems);
  const file = (code: Code): Problem => ({
    level: 'error',
    sheet: 'children',
    row: null,
    column: null,
    code,
  });
  if (children === null) problems.push(file('sheet_missing'));
  const families = (children ?? []).map(familyOf);
  const plans = plansOf(items ?? []);
  if (problems.length === 0 && families.length === 0 && plans.length === 0)
    problems.push(file('no_rows'));
  checkPhones(families, problems);
  checkTwice(families, problems);
  return { families, plans, problems };
}
