import { cookies } from 'next/headers';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import type { Surface } from '@/lib/surfaces';
import { ChildList } from './child-list';
import { ChildProfile } from './child-profile';

/** The children section of the console and the teacher app: the list, or one record. */
export async function Children({ surface, record }: { surface: Surface; record: string | null }) {
  const roles = sessionFrom(await cookies())?.roles ?? [];
  return (
    <ViewerProvider surface={surface} roles={roles}>
      {record ? <ChildProfile key={record} id={record} /> : <ChildList />}
    </ViewerProvider>
  );
}
