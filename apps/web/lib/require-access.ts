import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { STUB_FAIL_COOKIE, isStubAuthEnabled, sessionFrom } from './session';
import {
  accessFor,
  resolveSection,
  type SectionId,
  type Surface,
  type SurfaceAccess,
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

export async function requireSection(
  surface: Surface,
  params: Promise<{ section?: string[] }>,
): Promise<SectionId> {
  const [entry, { section }] = await Promise.all([requireSurface(surface), params]);
  const id = resolveSection(entry, section ?? []);
  if (!id) notFound();

  const failure = isStubAuthEnabled() && (await cookies()).get(STUB_FAIL_COOKIE)?.value;
  if (failure) throw new TracedError('stub failure', failure);
  return id;
}
