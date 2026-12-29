/** What a day is expected to have (Design §12; KF-S4-ACT-007). A gap is a reminder. */
export const EXPECTED = ['MEAL', 'NAP', 'MOOD'] as const;
export type ExpectedLog = (typeof EXPECTED)[number];

export const missingFrom = (types: Iterable<string>): ExpectedLog[] => {
  const logged = new Set(types);
  return EXPECTED.filter((type) => !logged.has(type));
};
