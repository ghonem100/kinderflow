/**
 * The text of a report without any AI (KF-S4-RPT-002; SAD §7.2 falls back to it). The
 * same day gives the same text. Neither language says whether the child is a boy or a
 * girl, because nobody asked.
 */
import type { DaySnapshot, SnapshotEvent } from './snapshot.ts';

export interface ReportText {
  readonly ar: string;
  readonly en: string;
}

type Words<K extends string> = Readonly<Record<K, readonly [ar: string, en: string]>>;
type Of<T extends SnapshotEvent['type']> = Extract<SnapshotEvent, { type: T }>;

const MEAL: Words<Of<'MEAL'>['meal']> = {
  BREAKFAST: ['الفطور', 'breakfast'],
  LUNCH: ['الغداء', 'lunch'],
  SNACK: ['الوجبة الخفيفة', 'snack'],
};
const EATEN: Words<Of<'MEAL'>['amount_eaten']> = {
  ALL: ['الكمية كلها', 'ate all of it'],
  MOST: ['معظم الكمية', 'ate most of it'],
  SOME: ['بعض الكمية', 'ate some of it'],
  NONE: ['بدون أكل', 'did not eat'],
};
const MOOD: Words<Of<'MOOD'>['mood']> = {
  HAPPY: ['سعادة', 'happy'],
  CALM: ['هدوء', 'calm'],
  TIRED: ['تعب', 'tired'],
  UPSET: ['انزعاج', 'upset'],
  UNWELL: ['توعّك', 'not feeling well'],
};
const AREA: Words<Of<'LEARNING'>['area']> = {
  ART: ['الفن', 'art'],
  LANGUAGE: ['اللغة', 'language'],
  MATH: ['الأرقام', 'numbers'],
  MOVEMENT: ['الحركة', 'movement'],
  MUSIC: ['الموسيقى', 'music'],
  OUTDOOR: ['اللعب في الخارج', 'outdoor play'],
  PLAY: ['اللعب', 'play'],
};

/** Arabic counts one, two, three to ten, and more, each in its own way. */
function countedAr(count: number, forms: readonly [one: string, two: string, few: string]) {
  if (count === 1) return forms[0];
  if (count === 2) return forms[1];
  const rest = count % 100;
  return `${count} ${rest >= 3 && rest <= 10 ? forms[2] : forms[0].split(' ')[0]}`;
}
const countedEn = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

function lengthOf(minutes: number): readonly [ar: string, en: string] {
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  const ar = [
    ...(hours > 0 ? [countedAr(hours, ['ساعة', 'ساعتان', 'ساعات'])] : []),
    ...(rest > 0 || hours === 0 ? [minutesAr(rest)] : []),
  ].join(' و');
  const en = [
    ...(hours > 0 ? [countedEn(hours, 'hour')] : []),
    ...(rest > 0 || hours === 0 ? [countedEn(rest, 'minute')] : []),
  ].join(' and ');
  return [ar, en];
}
const minutesAr = (minutes: number) =>
  minutes === 0 ? 'أقل من دقيقة' : countedAr(minutes, ['دقيقة', 'دقيقتان', 'دقائق']);

const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];

/** The first line of a report, whoever wrote the rest. */
export const titleOf = ({ child }: DaySnapshot): ReportText => ({
  ar: `يوم ${child.first_name.ar} في الحضانة`,
  en: `${child.first_name.en}’s day at nursery`,
});

/** Null when there is nothing to write about. */
export function templateDraft(snapshot: DaySnapshot): ReportText | null {
  const { events } = snapshot;
  if (events.length === 0) return null;
  const of = <T extends SnapshotEvent['type']>(type: T): Of<T>[] =>
    events.filter((event): event is Of<T> => event.type === type);
  const title = titleOf(snapshot);
  const lines: (readonly [ar: string, en: string])[] = [[title.ar, title.en]];
  const say = (ar: string, en: string, items: readonly (readonly [string, string])[]) => {
    if (items.length > 0)
      lines.push([
        `${ar}: ${items.map(([it]) => it).join('، ')}.`,
        `${en}: ${items.map(([, it]) => it).join(', ')}.`,
      ]);
  };
  say(
    'الوجبات',
    'Meals',
    of('MEAL').map(({ meal, amount_eaten: eaten }) => [
      `${MEAL[meal][0]} (${EATEN[eaten][0]})`,
      `${MEAL[meal][1]} (${EATEN[eaten][1]})`,
    ]),
  );
  say(
    'النوم',
    'Nap',
    of('NAP').map(({ at, until, minutes }) => {
      const [ar, en] = lengthOf(minutes);
      return [`من ${at} إلى ${until} (${ar})`, `${at} to ${until} (${en})`];
    }),
  );
  say(
    'المزاج',
    'Mood',
    unique(of('MOOD').map(({ mood }) => mood)).map((mood) => MOOD[mood]),
  );
  say(
    'التعلّم واللعب',
    'Learning and play',
    unique(of('LEARNING').map(({ area }) => area)).map((area) => AREA[area]),
  );
  const changes = of('DIAPER').filter(({ kind }) => kind !== 'DRY').length;
  const checks = of('DIAPER').length;
  if (changes > 0)
    say('تغيير الحفاض', 'Diaper changes', [
      [countedAr(changes, ['مرة واحدة', 'مرتان', 'مرات']), String(changes)],
    ]);
  else if (checks > 0) say('الحفاض', 'Diaper', [['جاف عند الفحص', 'dry when checked']]);
  if (of('NOTE').length > 0)
    lines.push([
      'كتبت لكم الحضانة ملاحظة مع أنشطة اليوم.',
      'The nursery left you a note with today’s activities.',
    ]);
  const text = (language: 0 | 1) =>
    lines
      .map((line) => line[language])
      .join('\n')
      .slice(0, 4000);
  return { ar: text(0), en: text(1) };
}
