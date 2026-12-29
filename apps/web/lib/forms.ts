/**
 * Reading a form and saying what is wrong with it.
 *
 * Every control is named by the JSON Pointer of the value it holds. The body,
 * the schema's issues and the API's `errors[]` then all speak of the same
 * names, and nothing has to translate between them.
 */
import type { Messages } from '@kf/i18n';
import { isCurrency, parseMoney, type Money } from '@kf/shared';
import { ApiError, type ErrorMessageKey } from './api/error';

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type Container = { [key: string]: Json };

export type ProblemKey = `fields.invalid.${keyof Messages['fields']['invalid']}` | ErrorMessageKey;
/** What is wrong, by the name of the control. */
export type Problems = Readonly<Record<string, ProblemKey>>;

/** Arabic keyboards type ٠-٩, and some type ۰-۹. */
export const toLatinDigits = (value: string): string =>
  // Both blocks start at a multiple of 16, so the low bits are the digit.
  value.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) & 0xf));

/** People write a phone number their own way. The API wants E.164. */
export function normalizePhone(value: string): string {
  const compact = toLatinDigits(value)
    .replace(/[^\d+]/g, '')
    .replace(/^00/, '+');
  if (/^01[0125]\d{8}$/.test(compact)) return `+2${compact}`;
  if (/^201[0125]\d{8}$/.test(compact)) return `+${compact}`;
  return compact;
}

const normalizeId = (value: string): string => toLatinDigits(value).replace(/\s/g, '');

/** Sets the value at a pointer. `undefined` only makes sure that its container exists. */
function place(root: Container, pointer: string, value: Json | undefined): void {
  const path = pointer.split('/').slice(1);
  const last = path.pop() ?? '';
  let at: Container = root;
  path.forEach((key, index) => {
    const next = path[index + 1] ?? last;
    at[key] ??= /^\d+$/.test(next) ? [] : {};
    at = at[key] as Container;
  });
  if (value !== undefined) at[last] = value;
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const isControl = (element: Element): element is Control =>
  element instanceof HTMLInputElement ||
  element instanceof HTMLSelectElement ||
  element instanceof HTMLTextAreaElement;

export const controlsOf = (form: HTMLFormElement): Control[] =>
  [...form.elements].filter(isControl).filter(({ name }) => name.startsWith('/'));

/** Controls, and groups that a message is about: `<fieldset data-pointer="/guardians">`. */
export const targetsOf = (form: HTMLFormElement): { name: string; element: HTMLElement }[] =>
  [...form.querySelectorAll<HTMLElement>('[name^="/"], [data-pointer]')].map((element) => ({
    name: element.dataset.pointer ?? element.getAttribute('name') ?? '',
    element,
  }));

/** What a person typed and ticked, by control. For drafts; the body is `bodyOf`. */
export function answersOf(form: HTMLFormElement): Record<string, string | boolean> {
  const answers: Record<string, string | boolean> = {};
  for (const control of controlsOf(form)) {
    if (control instanceof HTMLInputElement && control.type === 'checkbox') {
      answers[control.name] = control.checked;
    } else if (!(control instanceof HTMLInputElement && control.type === 'radio')) {
      answers[control.name] = control.value;
    } else if (control.checked) {
      answers[control.name] = control.value;
    }
  }
  return answers;
}

/** Puts `answersOf` back into a form that has the same controls. */
export function fillIn(
  form: HTMLFormElement,
  answers: Readonly<Record<string, string | boolean>>,
): void {
  for (const control of controlsOf(form)) {
    const answer = answers[control.name];
    if (answer === undefined) continue;
    if (typeof answer === 'boolean') (control as HTMLInputElement).checked = answer;
    else if (control.type === 'radio') {
      (control as HTMLInputElement).checked = control.value === answer;
    } else control.value = answer;
  }
}

/** The amount that a person typed. Spaces and invisible direction marks come along with a paste. */
export const amountIn = (text: string, currency: string): Money | null =>
  isCurrency(currency)
    ? parseMoney(text.replace(/[\s\u200E\u200F\u061C\u2066-\u2069]/g, ''), currency)
    : null;

const wholeIn = (text: string): number | null => {
  const digits = toLatinDigits(text);
  return /^\d{1,9}$/.test(digits) ? Number(digits) : null;
};

function valueOf(control: Control): Json | undefined {
  if (control instanceof HTMLInputElement) {
    if (control.type === 'file') return undefined;
    if (control.type === 'checkbox') return control.checked;
    if (control.type === 'radio') {
      if (!control.checked) return undefined;
      return control.value === 'true' ? true : control.value === 'false' ? false : control.value;
    }
  }
  const text = control.value.trim();
  if (text === '') return 'nullable' in control.dataset ? null : undefined;
  if (control.type === 'tel') return normalizePhone(text);
  // What cannot be read as a number goes on as text, and the schema refuses it.
  if (control.dataset.currency) return amountIn(text, control.dataset.currency)?.minor ?? text;
  // Percentages are integers too: 12.5% is 1250 basis points, which are hundredths like piastres.
  if ('percent' in control.dataset) return amountIn(text, 'EGP')?.minor ?? text;
  if ('integer' in control.dataset) return wholeIn(text) ?? text;
  return control.name.endsWith('/national_id') ? normalizeId(text) : text;
}

/**
 * The request body a form holds. An empty control is left out, or sent as null
 * when it has `data-nullable`: that is how an optional value is cleared.
 */
export function bodyOf(form: HTMLFormElement): Record<string, unknown> {
  const body: Container = {};
  for (const control of controlsOf(form)) place(body, control.name, valueOf(control));
  return body;
}

/** Only the members that differ from what the form held when it opened. */
export const changesIn = (
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(after).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key]),
    ),
  );

const BY_FIELD: Readonly<Record<string, keyof Messages['fields']['invalid']>> = {
  ar: 'nameAr',
  en: 'nameEn',
  full_name: 'fullName',
  date_of_birth: 'dateOfBirth',
  phone: 'phone',
  email: 'email',
  national_id: 'nationalId',
  relationship: 'relationship',
  guardians: 'primaryGuardian',
  children: 'children',
  audience: 'audience',
  body: 'body',
  content: 'content',
  description: 'description',
  actions_taken: 'actionsTaken',
  severity: 'choice',
  outcome: 'choice',
  contacted_at: 'callTime',
  note: 'note',
  guardian_id: 'guardian',
  branch_id: 'branch',
  classroom_id: 'classroom',
  reason: 'reason',
  summary: 'summary',
  category: 'choice',
  type: 'choice',
  title: 'title',
  expires_on: 'date',
  valid_until: 'date',
  withdrawn_on: 'date',
  media_id: 'file',
  medication_name: 'medicationName',
  dose: 'dose',
  route: 'route',
  window_start: 'clock',
  window_end: 'timeOrder',
  valid_from: 'date',
  signed_name: 'signature',
  occurred_at: 'time',
  pickup_person_id: 'person',
  presented_person: 'person',
  amount_minor: 'amount',
  rate_bp: 'percent',
  position: 'number',
  from_child: 'number',
  due_days: 'number',
  grace_days: 'number',
  reminder_days: 'days',
  fee_plan_id: 'choice',
  period: 'choice',
  method: 'choice',
  cycle_month: 'choice',
  starts_on: 'date',
  ends_on: 'endDate',
  received_at: 'pastTime',
  payment_instructions: 'other',
  display_name: 'fullName',
  role: 'choice',
  closing_time: 'clock',
  late_pickup_grace_minutes: 'number',
  capacity: 'number',
  min_months: 'number',
  max_months: 'maxMonths',
};

export const problemsAt = (pointers: readonly string[]): Problems =>
  Object.fromEntries(
    pointers.map((pointer) => [
      pointer,
      `fields.invalid.${BY_FIELD[pointer.split('/').at(-1) ?? ''] ?? 'other'}` as const,
    ]),
  );

/** Codes that are about one field, though the API names no pointer for them. */
const CODE_FIELD = {
  CLASSROOM_CAPACITY_EXCEEDED: ['/classroom_id', 'errors.classroom_capacity_exceeded'],
  AGE_RANGE_VIOLATION: ['/classroom_id', 'errors.age_range_violation'],
  VAL_PICKUP_PERSON_REQUIRED: ['/presented_person', 'errors.val_pickup_person_required'],
} as const;

export function problemsFrom(error: unknown): Problems {
  if (!(error instanceof ApiError)) return {};
  if (error.code && error.code in CODE_FIELD) {
    const [field, message] = CODE_FIELD[error.code as keyof typeof CODE_FIELD];
    return { [field]: message };
  }
  return Object.fromEntries(
    (error.problem?.errors ?? []).flatMap(({ pointer, code }) =>
      Object.entries({
        ...problemsAt([pointer]),
        ...(code === 'names_other_child'
          ? { [pointer]: 'fields.invalid.namesOtherChild' as const }
          : {}),
      }),
    ),
  );
}

/** The part of a zod schema a form needs. */
export interface Schema {
  safeParse(
    value: unknown,
  ):
    | { success: true; data: unknown }
    | { success: false; error: { issues: readonly { path: readonly PropertyKey[] }[] } };
}

export function problemsIn(schema: Schema, body: unknown): Problems {
  const parsed = schema.safeParse(body);
  if (parsed.success) return {};
  return problemsAt(parsed.error.issues.map(({ path }) => `/${path.map(String).join('/')}`));
}
