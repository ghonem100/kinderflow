/**
 * Answers like a well-behaved model, without a network and without cost: for development,
 * for tests, and for the evals in CI. It reads what a model would read, so a change of the
 * prompt's input breaks it too.
 */
import { LlmProvider, type LlmAnswer, type LlmRequest } from '../application/llm-provider.ts';
import { NAME } from '../domain/check-draft.ts';
import type { Language } from '../domain/day.ts';
import { AMOUNTS, AREAS, MEALS, MOODS, THINGS } from '../domain/words.ts';

interface Sent {
  readonly id: string;
  readonly type: string;
  readonly [key: string]: unknown;
}
type Table = Readonly<Record<string, Readonly<Record<Language, readonly string[]>>>>;

export class FakeProvider extends LlmProvider {
  readonly model = 'fake';

  async generate({ input, system }: LlmRequest): Promise<LlmAnswer> {
    const { events } = JSON.parse(input) as { events: Sent[] };
    const languages = (['ar', 'en'] as const).filter((it) =>
      system.includes(it === 'ar' ? 'Words in Arabic' : 'Words in English'),
    );
    const output = Object.fromEntries(languages.map((it) => [it, sentences(events, it)]));
    return {
      output,
      model: this.model,
      usage: {
        inputTokens: Math.ceil((system.length + input.length) / 4),
        outputTokens: Math.ceil(JSON.stringify(output).length / 4),
      },
    };
  }
}

function sentences(events: readonly Sent[], language: Language) {
  const word = (table: Table, key: unknown) => table[String(key)]![language][0]!;
  const of = (type: string) => events.filter((event) => event.type === type);
  const [and, comma] = language === 'ar' ? [' و', '، '] : [' and ', ', '];
  const list = (items: readonly string[]) =>
    [items.slice(0, -1).join(comma), items.at(-1)!].filter(Boolean).join(and);
  const say = (about: readonly Sent[], ar: () => string, en: () => string) =>
    about.length === 0
      ? []
      : [{ text: language === 'ar' ? ar() : en(), events: about.map(({ id }) => id) }];
  const meals = () =>
    of('MEAL')
      .map((it) => `${word(MEALS, it['meal'])} (${word(AMOUNTS, it['amount_eaten'])})`)
      .join(comma);
  const naps = (to: string) =>
    list(of('NAP').map((it) => `${String(it['from'])}${to}${String(it['until'])}`));
  const words = (type: string, table: Table, key: string) =>
    list([...new Set(of(type).map((it) => word(table, it[key])))]);
  const changed = of('DIAPER').filter((it) => it['changed'] === true);
  const dry = of('DIAPER').filter((it) => it['changed'] !== true);
  return [
    ...say(
      of('MEAL'),
      () => `وجبات ${NAME}: ${meals()}.`,
      () => `Meals for ${NAME}: ${meals()}.`,
    ),
    ...say(
      of('NAP'),
      () => `النوم من ${naps(' إلى ')}.`,
      () => `Nap from ${naps(' to ')}.`,
    ),
    ...say(
      of('MOOD'),
      () => `المزاج اليوم: ${words('MOOD', MOODS, 'mood')}.`,
      () => `Mood today: ${words('MOOD', MOODS, 'mood')}.`,
    ),
    ...say(
      of('LEARNING'),
      () => `من أنشطة اليوم: ${words('LEARNING', AREAS, 'area')}.`,
      () => `Activities today: ${words('LEARNING', AREAS, 'area')}.`,
    ),
    ...say(
      changed,
      () => `عدد مرات تغيير الحفاض: ${changed.length}.`,
      () => `Times the diaper was changed: ${changed.length}.`,
    ),
    ...say(
      dry,
      () => 'الحفاض جاف عند الفحص.',
      () => 'The diaper was dry when checked.',
    ),
    ...say(
      of('NOTE'),
      () => `تركت الحضانة ${THINGS.NOTE.ar[0]} مع التقرير.`,
      () => 'The nursery left a note with the report.',
    ),
  ];
}
