/**
 * Search by name (KF-S2-CHILD-011): what contains the typed text, best first. That is
 * the names that begin with it, then those with a word that does.
 *
 * The trigram indexes answer which names match. Ranking them happens here, so that who
 * may see a record is written down once, in the Prisma filter, and not again in SQL.
 */
import type { PrismaService } from '../../../shared-kernel/database/prisma.service.ts';
import { requireValid } from '../../../shared-kernel/database/versioned.ts';
import type { Keyset } from '../../../shared-kernel/http/pagination.ts';
import { getTenantStore } from '../../../shared-kernel/tenancy/tenant-context.ts';

const SHORTEST = 2;

/** Inside a unit of work: the form in which the `search_*` columns hold a name. */
export async function searchKey(typed: string): Promise<string> {
  const tx = getTenantStore()!.tx as unknown as Pick<PrismaService['base'], '$queryRaw'>;
  const [row] = await tx.$queryRaw<{ key: string }[]>`SELECT name_search_key(${typed}) AS key`;
  const { key } = row!;
  if (key.length < SHORTEST)
    requireValid({ pointer: '/q', code: 'minLength', message: 'type at least two letters' });
  return key;
}

interface Match {
  readonly id: string;
  readonly names: readonly (string | null)[];
}

/** The ids, best match first. */
export function ranked(key: string, matches: readonly Match[]): string[] {
  const rank = (name: string | null): number =>
    name?.startsWith(key) ? 0 : name?.includes(` ${key}`) ? 1 : 2;
  const { compare } = new Intl.Collator('ar');
  return matches
    .map(({ id, names }) => ({ id, name: names[0] ?? '', rank: Math.min(...names.map(rank)) }))
    .sort((a, b) => a.rank - b.rank || compare(a.name, b.name) || (a.id < b.id ? -1 : 1))
    .map(({ id }) => id);
}

/** When the record that the last page ended with is gone, there is no next page. */
export function pageOf(ids: readonly string[], { after, take }: Keyset): string[] {
  if (after === null) return ids.slice(0, take);
  const at = ids.indexOf(after);
  return at < 0 ? [] : ids.slice(at + 1, at + 1 + take);
}

export function inOrder<T extends { readonly id: string }>(ids: readonly string[], rows: T[]): T[] {
  return [...rows].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
}
