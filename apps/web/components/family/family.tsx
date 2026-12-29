import { cookies } from 'next/headers';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import { Feed } from './feed';
import { Archive, FamilyReport } from './reports';

/** The feed and the reports of a parent. A report's address names the child, and the day in `?date=`. */
export async function Family({
  section,
  childId,
}: {
  section: 'feed' | 'reports';
  childId: string | null;
}) {
  const roles = sessionFrom(await cookies())?.roles ?? [];
  return (
    <ViewerProvider surface="parent" roles={roles}>
      {section === 'feed' ? <Feed /> : childId ? <FamilyReport childId={childId} /> : <Archive />}
    </ViewerProvider>
  );
}
