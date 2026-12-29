import { MESSAGES } from '@kf/i18n';
import { expect, test } from 'vitest';
import { SHEETS } from '../../api/src/modules/onboarding/domain/columns';

test('a mistake names the column as the file does', () => {
  for (const locale of ['ar', 'en'] as const)
    expect(MESSAGES[locale].imports.columns).toEqual(
      Object.fromEntries(
        Object.values(SHEETS).flatMap(({ columns }) =>
          Object.entries(columns).map(([id, names]) => [id, names[locale]]),
        ),
      ),
    );
});
