import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { STUB_FAIL_COOKIE, isStubAuthEnabled, sessionFrom } from './session';
import {
  accessFor,
  resolvePage,
  type SectionId,
  type Surface,
  type SurfaceAccess,
  type SurfacePage,
} from './surfaces';
import { TracedError } from './trace';

/**
 * The same check as `proxy.ts`, repeated where the page renders. The proxy owns
 * the 404 status; this makes sure a surface never renders if the proxy is
 * skipped by a matcher change or a framework bug.
 */
export async function requireSurface(surface: Surface): Promise<SurfaceAccess> {
  const entry = accessFor(sessionFrom(await cookies())?.roles ?? [], surface);
  if (!entry) notFound();
  return entry;
}

type SectionParams = Promise<{ section?: string[] }>;

export async function requirePage(surface: Surface, params: SectionParams): Promise<SurfacePage> {
  const [entry, { section }] = await Promise.all([requireSurface(surface), params]);
  const page = resolvePage(entry, section ?? []);
  if (!page) notFound();

  const failure = isStubAuthEnabled() && (await cookies()).get(STUB_FAIL_COOKIE)?.value;
  if (failure) throw new TracedError('stub failure', failure);
  return page;
}

/** For a surface whose sections have no records. */
export const requireSection = async (surface: Surface, params: SectionParams): Promise<SectionId> =>
  (await requirePage(surface, params)).section;
