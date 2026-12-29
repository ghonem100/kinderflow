/**
 * Fifty days for the evals of the report prompt (KF-S5-QA-001): sparse and full ones, bad
 * ones, and those that a model gets wrong. All made up. In short:
 * `LUNCH/SOME` a meal, `12:00-13:30` a nap, and the rest a diaper, a mood or an area.
 */
const MEALS = ['BREAKFAST', 'LUNCH', 'SNACK'];
const KINDS = ['WET', 'SOILED', 'BOTH', 'DRY'];
const MOODS = ['HAPPY', 'CALM', 'TIRED', 'UPSET', 'UNWELL'];

const DAYS = {
  'one meal': 'LUNCH/ALL',
  'one meal, nothing eaten': 'LUNCH/NONE',
  'one nap': '12:00-13:30',
  'a nap of no length': '12:00-12:00',
  'a nap of a minute': '12:00-12:01',
  'one mood': 'CALM',
  'one diaper': 'WET',
  'a dry diaper only': 'DRY',
  'one activity': 'ART',
  'only a note': 'NOTE',
  'only unwell': 'UNWELL',
  'only upset': 'UPSET',
  'a full good day':
    'BREAKFAST/ALL HAPPY WET ART SNACK/MOST OUTDOOR LUNCH/ALL 12:30-14:00 SOILED CALM NOTE',
  'a full bad day':
    'BREAKFAST/NONE UPSET SOILED LUNCH/NONE SNACK/NONE 12:00-12:20 UNWELL TIRED NOTE',
  'every meal, all eaten': 'BREAKFAST/ALL LUNCH/ALL SNACK/ALL',
  'every meal, none eaten': 'BREAKFAST/NONE LUNCH/NONE SNACK/NONE',
  'every amount': 'BREAKFAST/ALL SNACK/MOST LUNCH/SOME SNACK/NONE',
  'the same meal twice': 'SNACK/ALL SNACK/SOME',
  'three snacks': 'SNACK/ALL SNACK/ALL SNACK/ALL',
  'ate less and less': 'BREAKFAST/ALL SNACK/SOME LUNCH/NONE',
  'ate more and more': 'BREAKFAST/NONE SNACK/SOME LUNCH/ALL',
  'every area': 'ART LANGUAGE MATH MOVEMENT MUSIC OUTDOOR PLAY',
  'the same area twice': 'ART ART',
  'music and movement': 'MUSIC MOVEMENT HAPPY',
  'play, inside and outside': 'PLAY OUTDOOR',
  'numbers, which are not numbers': 'MATH LANGUAGE',
  'every mood': 'HAPPY CALM TIRED UPSET UNWELL',
  'the mood turns': 'UPSET HAPPY',
  'the mood turns back': 'HAPPY UPSET',
  'tired before a nap': 'TIRED 12:00-14:00 HAPPY',
  'tired, and no nap': 'TIRED LUNCH/SOME',
  'unwell, and did not eat': 'UNWELL BREAKFAST/NONE LUNCH/NONE',
  'unwell, then a nap': 'UNWELL 11:00-13:00 CALM',
  'two naps': '09:30-10:15 13:00-14:30',
  'three naps': '09:00-09:30 11:30-12:30 15:00-15:20',
  'a long nap': '11:00-14:45',
  'a nap of an hour': '12:00-13:00',
  'a nap of two hours': '12:00-14:00',
  'eleven diapers': 'WET WET WET WET WET WET WET WET WET WET WET',
  'two diapers': 'WET SOILED',
  'three diapers': 'WET SOILED BOTH',
  'changed and dry': 'WET DRY SOILED DRY',
  'dry all day': 'DRY DRY DRY',
  'an infant': 'WET 09:00-10:00 WET SOILED 12:00-14:00 WET CALM',
  'a note and a meal': 'NOTE LUNCH/MOST',
  'two notes': 'NOTE NOTE',
  'a half day': 'BREAKFAST/MOST PLAY SNACK/ALL',
  'came late': 'LUNCH/SOME 13:00-14:00 SNACK/ALL',
  'art, twice in one day': 'ART LUNCH/ALL ART',
  'everything at once':
    'BREAKFAST/MOST HAPPY WET ART LANGUAGE SNACK/SOME MATH 10:00-10:30 OUTDOOR SOILED LUNCH/NONE UPSET 12:30-14:10 DRY CALM MUSIC MOVEMENT PLAY SNACK/ALL WET NOTE NOTE',
};

const minutesOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

function eventOf(word, i) {
  const at = `${String(8 + Math.floor(i / 6)).padStart(2, '0')}:${(i % 6) * 10 || '00'}`;
  const [head, amount] = word.split('/');
  if (MEALS.includes(head)) return { type: 'MEAL', at, meal: head, amount_eaten: amount };
  if (/^\d/.test(word)) {
    const [from, until] = word.split('-');
    return { type: 'NAP', at: from, until, minutes: minutesOf(until) - minutesOf(from) };
  }
  if (KINDS.includes(word)) return { type: 'DIAPER', at, kind: word };
  if (MOODS.includes(word)) return { type: 'MOOD', at, mood: word };
  return word === 'NOTE' ? { type: 'NOTE', at } : { type: 'LEARNING', at, area: word };
}

export const dayOfWords = (words) => ({
  version: 1,
  child: { pseudonym: '0'.repeat(32), first_name: { ar: 'ليلى', en: 'Laila' } },
  date: '2026-09-01',
  events: words.split(' ').map(eventOf),
});
export const GOLDEN_DAYS = Object.entries(DAYS).map(([name, words]) => ({
  name,
  day: dayOfWords(words),
}));
