import { cookies } from 'next/headers';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import type { Surface } from '@/lib/surfaces';
import { Announcements } from './list';
import { AnnouncementRecord } from './record';

/** The announcements section of a surface: the list, or one of them. */
export async function AnnouncementSection({
  surface,
  record,
}: {
  surface: Surface;
  record: string | null;
}) {
  const roles = sessionFrom(await cookies())?.roles ?? [];
  return (
    <ViewerProvider surface={surface} roles={roles}>
      {record ? <AnnouncementRecord key={record} id={record} /> : <Announcements />}
    </ViewerProvider>
  );
}
