/** Rules about children that need no database (Domain §2.3; BR-02 to BR-04, BR-20). */

export interface Violation {
  readonly pointer: string;
  readonly code: string;
  readonly message: string;
}

/** The statuses of a child who sits in a classroom, and so takes a seat. */
export const SEATED = ['ENROLLED', 'PAUSED'] as const;
/** The statuses of a child who is still a child of the nursery. */
export const IN_CARE = ['ADMITTED', ...SEATED] as const;

export const isInCare = (status: string): boolean =>
  (IN_CARE as readonly string[]).includes(status);

const DAY_MS = 86_400_000;

/** A date column: midnight UTC of a calendar day. */
export const dayOf = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);
export const isoDay = (day: Date): string => day.toISOString().slice(0, 10);

/** The calendar day at the nursery, whatever the server's clock says. */
export const todayIn = (timezone: string, now = new Date()): Date =>
  dayOf(new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(now));

export const daysBefore = (day: Date, days: number): Date =>
  new Date(day.getTime() - days * DAY_MS);

/** 29 February becomes 28 February in a year without one. */
export function yearsAfter(day: Date, years: number): Date {
  const after = new Date(day);
  after.setUTCFullYear(day.getUTCFullYear() + years);
  if (after.getUTCMonth() !== day.getUTCMonth()) after.setUTCDate(0);
  return after;
}

/** Completed months. */
export function ageInMonths(born: Date, on: Date): number {
  const months =
    (on.getUTCFullYear() - born.getUTCFullYear()) * 12 + on.getUTCMonth() - born.getUTCMonth();
  return on.getUTCDate() < born.getUTCDate() ? months - 1 : months;
}

const EARLIEST_BIRTH = '2000-01-01';

export const checkBirth = (born: string, today: Date): Violation | null =>
  born >= EARLIEST_BIRTH && dayOf(born) <= today
    ? null
    : {
        pointer: '/date_of_birth',
        code: 'dateOfBirth',
        message: 'date_of_birth must be a real birthday, not in the future',
      };

export function checkWithdrawal(
  day: Date,
  { today, enrolledOn }: { readonly today: Date; readonly enrolledOn: Date | null },
): Violation | null {
  const problem = (message: string): Violation => ({
    pointer: '/withdrawn_on',
    code: 'withdrawnOn',
    message,
  });
  if (day > today) return problem('withdrawn_on must not be in the future');
  if (enrolledOn && day < enrolledOn) return problem('withdrawn_on is before the first day');
  return null;
}

interface LinkFields {
  readonly guardian_id?: string | undefined;
  readonly profile?: object | undefined;
  readonly is_primary: boolean;
}

/** One guardian of a form: named, or described, and not both. */
export const checkLink = (link: LinkFields, pointer = ''): Violation | null =>
  (link.guardian_id === undefined) !== (link.profile === undefined)
    ? null
    : {
        pointer: `${pointer}/guardian_id`,
        code: 'guardianLink',
        message: 'send either guardian_id or profile',
      };

/** BR-04: a child is admitted with a primary guardian. */
export function checkGuardians(links: readonly LinkFields[]): Violation[] {
  if (!links.some(({ is_primary: primary }) => primary))
    return [
      { pointer: '/guardians', code: 'primaryGuardian', message: 'one guardian must be primary' },
    ];
  const seen = new Set<string>();
  return links.flatMap((link, i) => {
    const violation = checkLink(link, `/guardians/${i}`);
    if (violation) return [violation];
    if (!link.guardian_id) return [];
    if (!seen.has(link.guardian_id)) {
      seen.add(link.guardian_id);
      return [];
    }
    return [
      {
        pointer: `/guardians/${i}/guardian_id`,
        code: 'duplicate',
        message: 'this guardian is already in the list',
      },
    ];
  });
}

/** A question is answered once in one request. */
export const checkConsents = (answers: readonly { readonly type: string }[]): Violation[] =>
  answers.flatMap(({ type }, i) =>
    answers.findIndex((answer) => answer.type === type) === i
      ? []
      : [
          {
            pointer: `/consents/${i}/type`,
            code: 'duplicate',
            message: 'this question is already answered',
          },
        ],
  );
