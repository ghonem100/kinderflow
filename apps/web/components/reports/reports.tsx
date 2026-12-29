import { cookies } from 'next/headers';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import { ManagerQueue, TeacherQueue } from './queue';
import { ManagerReview, TeacherReview } from './review';

/** The reports section of the staff surfaces: the day's queue, or one report. */
export async function Reports({
  surface,
  record,
}: {
  surface: 'teacher' | 'console';
  record: string | null;
}) {
  const roles = sessionFrom(await cookies())?.roles ?? [];
  const Page =
    surface === 'teacher'
      ? { queue: TeacherQueue, review: TeacherReview }
      : { queue: ManagerQueue, review: ManagerReview };
  return (
    <ViewerProvider surface={surface} roles={roles}>
      {record ? <Page.review key={record} id={record} /> : <Page.queue />}
    </ViewerProvider>
  );
}
