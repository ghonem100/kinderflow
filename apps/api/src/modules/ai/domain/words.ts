/**
 * The words that a text may use for what was logged, in both languages. The prompt gives
 * them to the model, and the check of its answer (`check-draft.ts`) looks for them: a
 * word needs an event that it is about, and an event needs its word.
 *
 * The first word of each list is the one that the prompt names. An Arabic word also
 * counts with و, ف, ب, ل, ك or ال in front. `=` in front of a word means the whole word
 * and not the beginning of one.
 */
import type { DayEvent, Language } from './day.ts';

type Words = Readonly<Record<Language, readonly string[]>>;
const words = (ar: readonly string[], en: readonly string[]): Words => ({ ar, en });

export const MEALS = {
  BREAKFAST: words(['الفطور', 'فطور', 'افطار', 'فطار'], ['breakfast']),
  LUNCH: words(['الغداء', 'غداء', 'غدا'], ['lunch']),
  SNACK: words(['الوجبة الخفيفة', 'خفيفه', 'سناك'], ['snack']),
};
export const AMOUNTS = {
  ALL: words(
    ['الكمية كلها', '=كلها', '=كله', '=كامل', '=كامله', '=كاملا'],
    ['all of it', '=all', '=whole', '=everything', '=entire', '=finished'],
  ),
  MOST: words(['معظم الكمية', '=معظم', '=معظمها', '=معظمه', '=اغلب'], ['most of it', '=most']),
  SOME: words(
    ['بعض الكمية', '=بعض', '=بعضا', '=بعضها', '=قليل', '=قليلا', '=قليله', '=نصف'],
    ['some of it', '=some', '=little', '=bit', '=half', '=part'],
  ),
  NONE: words(
    ['بدون أكل', '=بدون', '=دون', '=رفض', '=رفضت', '=لم'],
    ['did not eat', '=not', '=nothing', '=refused', '=skipped', '=none', '=didn’t', "=didn't"],
  ),
};
export const MOODS = {
  HAPPY: words(
    ['سعادة', 'سعيد', 'سعاد', 'فرح', 'مبتسم', 'ابتسام', 'مبسوط', 'مرح'],
    ['happy', 'happi', 'cheer', 'joy', 'smil', 'glad', 'laugh', 'excited'],
  ),
  CALM: words(['هدوء', 'هادي', 'هادئ'], ['calm', 'peaceful', 'quiet', 'relaxed']),
  TIRED: words(
    ['تعب', '=تعب', '=متعب', '=متعبه', '=التعب', 'ارهاق', 'مرهق'],
    ['tired', 'exhaust', 'sleepy'],
  ),
  UPSET: words(
    ['انزعاج', 'منزعج', 'حزين', '=حزن', 'بكي', 'بكاء', '=بكت', 'غاضب', '=زعل', 'زعلان'],
    ['upset', 'sad', '=cried', '=crying', '=cry', 'angry', 'fussy', 'grumpy'],
  ),
  UNWELL: words(
    ['توعّك', 'توعك', 'متوعك', 'مريض', '=مرض', 'اعياء'],
    ['not feeling well', 'unwell', '=well', '=sick', '=ill', 'illness'],
  ),
};
export const AREAS = {
  ART: words(
    ['الفن', '=فن', '=الفن', 'فني', 'فنون', '=رسم', '=رسمت', 'تلوين', 'لون'],
    ['art', '=art', '=arts', 'paint', '=drawing', '=drew', '=craft', '=crafts', 'colour', 'color'],
  ),
  LANGUAGE: words(
    ['اللغة', 'لغه', 'لغوي', 'قصه', 'قصص', 'حروف', 'كلمات'],
    ['language', 'story', 'stories', '=words', '=letters', 'reading'],
  ),
  MATH: words(
    ['الأرقام', 'ارقام', 'حساب', '=العد', 'اعداد'],
    ['numbers', '=math', '=maths', 'counting', '=counted'],
  ),
  MOVEMENT: words(
    ['الحركة', 'حركه', 'حركي', 'رياض', 'رقص'],
    ['movement', '=exercise', 'dance', 'dancing', '=moving', 'gym'],
  ),
  MUSIC: words(
    ['الموسيقى', 'موسيقي', 'غناء', 'اغاني', 'اغنيه', '=غني', '=غنت', 'اناشيد'],
    ['music', '=sang', '=sing', 'singing', '=song', '=songs'],
  ),
  OUTDOOR: words(
    ['اللعب في الخارج', '=خارج', '=الخارج', 'حديقه', 'الهواء الطلق', '=طلق'],
    ['outdoor play', 'outdoor', '=outside', 'garden', 'playground'],
  ),
  PLAY: words(['اللعب', 'لعب', 'العاب'], ['play', '=play', '=played', '=playing', 'game', 'toy']),
};
export const THINGS = {
  EATING: words(
    ['وجبة', 'وجبه', 'وجبات', '=اكل', '=اكلت', '=الاكل', 'تناول', 'طعام', 'شهيه'],
    ['meal', '=ate', '=eat', '=eating', '=eaten', 'food', 'appetite'],
  ),
  NAP: words(
    ['النوم', '=نوم', '=نوما', '=نام', '=نامت', '=ينام', 'قيلوله', 'غفو', 'غفا'],
    ['nap', '=nap', '=naps', '=napped', '=napping', 'sleep', '=slept', 'asleep'],
  ),
  DIAPER: words(['الحفاض', 'حفاض', 'حفاظ'], ['diaper', 'nappy', 'nappies']),
  CHANGED: words(
    ['تغيير', '=غير', '=غيرنا', '=تغير', 'بدلنا', 'تبديل'],
    ['changed', '=change', '=changes', '=changed'],
  ),
  DRY: words(['جاف'], ['dry']),
  NOTE: words(['ملاحظة', 'ملاحظ'], ['note', '=note', '=notes']),
};

/**
 * Never in a draft, whatever was logged. What is medical is told by a person, and so is
 * bad news. The rest judges the child or the day.
 */
export const FORBIDDEN = words(
  [
    ...['دواء', 'ادويه', 'جرعه', 'طبيب', 'دكتور', 'مستشفي', 'حراره', '=حمي', 'سخونه'],
    ...['اصابه', 'اصيب', 'جرح', '=سقط', '=سقطت', '=وقع', '=وقعت', '=عض', '=عضه', 'كدمه'],
    ...['تقيا', '=قيء', 'استفراغ', 'اسهال', 'حساسيه', 'طفح', '=الم', 'تشخيص', 'حادث'],
    ...['للاسف', 'مشاغب', 'كسول', 'كسل', '=سيء', '=سيئ', '=سيئه', 'عنيد', 'نقلق', 'قلق'],
    ...['ممتاز', 'رائع', '=جميل', '=جميله', 'افضل', 'مذهل', 'فخور'],
  ],
  [
    ...[
      'medic',
      '=dose',
      '=doses',
      'doctor',
      '=nurse',
      '=nurses',
      'hospital',
      'fever',
      'temperature',
    ],
    ...['injur', '=hurt', '=fell', '=fall', 'bruise', '=bite', '=bitten', '=cut', 'bleed'],
    ...['vomit', 'diarr', 'allerg', '=rash', '=pain', 'diagnos', 'accident', 'cough'],
    ...['unfortunately', 'sadly', 'naughty', 'lazy', '=bad', 'stubborn', 'worr', 'concern'],
    ...['excellent', 'wonderful', 'amazing', 'lovely', 'great', '=best', 'proud', 'perfect'],
  ],
);

/** What a sentence about this event has to say. */
export function saidOf(event: DayEvent): readonly Words[] {
  switch (event.type) {
    case 'MEAL':
      return [MEALS[event.meal], AMOUNTS[event.amount_eaten]];
    case 'NAP':
      return [THINGS.NAP];
    case 'DIAPER':
      return [THINGS.DIAPER, event.kind === 'DRY' ? THINGS.DRY : THINGS.CHANGED];
    case 'MOOD':
      return [MOODS[event.mood]];
    case 'LEARNING':
      return [AREAS[event.area]];
    case 'NOTE':
      return [THINGS.NOTE];
  }
}

type Claim = readonly [Words, (event: DayEvent) => boolean];
const claims = <K extends string>(
  table: Readonly<Record<K, Words>>,
  holds: (event: DayEvent, key: K) => boolean,
): Claim[] =>
  (Object.keys(table) as K[]).map((key) => [table[key], (event) => holds(event, key)] as const);

/** What a word claims, and the events that bear it out. One of them has to be named. */
export const CLAIMS: readonly Claim[] = [
  ...claims(MEALS, (event, meal) => event.type === 'MEAL' && event.meal === meal),
  ...claims(MOODS, (event, mood) => event.type === 'MOOD' && event.mood === mood),
  ...claims(
    AREAS,
    (event, area) => event.type === 'LEARNING' && (event.area === area || area === 'PLAY'),
  ),
  [THINGS.EATING, ({ type }) => type === 'MEAL'],
  [THINGS.NAP, ({ type }) => type === 'NAP'],
  [THINGS.DIAPER, ({ type }) => type === 'DIAPER'],
  [THINGS.NOTE, ({ type }) => type === 'NOTE'],
];
/** These words are common, so they claim something only in a sentence about a meal or a diaper. */
export const MEAL_CLAIMS: readonly Claim[] = claims(
  AMOUNTS,
  (event, amount) => event.type === 'MEAL' && event.amount_eaten === amount,
);
export const DIAPER_CLAIMS: readonly Claim[] = [
  [THINGS.CHANGED, (event) => event.type === 'DIAPER' && event.kind !== 'DRY'],
  [THINGS.DRY, (event) => event.type === 'DIAPER' && event.kind === 'DRY'],
];

/** One spelling for the many of Arabic, and lower case. */
export const plain = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFC')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660));

/** Each word as it stands, and in Arabic also without what is written on to its front. */
export function tokensOf(text: string): readonly string[][] {
  return (plain(text).match(/[\p{L}'’]+/gu) ?? []).map((word) => {
    const forms = [word];
    const noAnd = word.replace(/^[وف]/, '');
    // "Some" begins with a ب of its own. Without it, the rest means "bit".
    const bare = noAnd.startsWith('بعض') ? noAnd : word.replace(/^[وف]?[بلك]?(ال)?/, '');
    // After ل the article loses its alif: للفن and للعب.
    const ofThe = [noAnd.replace(/^لل/, ''), noAnd.replace(/^لل/, 'ل')];
    for (const form of [noAnd, bare, ...ofThe])
      if (/^[\u0600-\u06FF]{2,}$/.test(form) && !forms.includes(form)) forms.push(form);
    return forms;
  });
}

export function says(tokens: readonly string[][], list: readonly string[]): boolean {
  return list.some((entry) => {
    // A phrase is for the prompt. Its words follow it in the list.
    if (entry.includes(' ')) return false;
    const whole = entry.startsWith('=');
    const word = plain(whole ? entry.slice(1) : entry);
    return tokens.some((forms) =>
      forms.some((form) => (whole ? form === word : form.startsWith(word))),
    );
  });
}
