import { ALL_PERMISSIONS } from '@kf/contracts';
import { expect, test } from 'vitest';
// The table that seeds `role_permissions`, so the screens cannot drift from the API.
// @ts-expect-error -- a plain script without types
import { derivePairs } from '../../api/prisma/seed-data/role-permission-matrix.mjs';
import { COVERED, may } from '@/lib/permissions';
import { ROLES } from '@/lib/surfaces';

test('the screens and the API agree on what each role may do', () => {
  const { pairs: seeded } = derivePairs(ALL_PERMISSIONS) as {
    pairs: { role: string; code: string }[];
  };
  const pairs = new Set(seeded.map(({ role, code }) => `${role} ${code}`));
  const codes = ALL_PERMISSIONS.filter((code) =>
    (COVERED as readonly string[]).includes(code.split(':')[0] ?? ''),
  ) as Parameters<typeof may>[1][];
  expect(codes.length).toBeGreaterThan(20);
  for (const role of ROLES) {
    for (const code of codes) {
      expect(may([role], code), `${role} ${code}`).toBe(pairs.has(`${role} ${code}`));
    }
  }
});
