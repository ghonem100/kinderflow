import { cookies } from 'next/headers';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import type { Surface } from '@/lib/surfaces';
import { ChildList } from './child-list';
import { ChildProfile } from './child-profile';
import { ChildSwitcher, MyChildren } from './my-children';

/** The children section of a surface: the list, or one record. */
export async function Children({ surface, record }: { surface: Surface; record: string | null }) {
  const roles = sessionFrom(await cookies())?.roles ?? [];
  return (
    <ViewerProvider surface={surface} roles={roles}>
      {surface === 'parent' && record ? <ChildSwitcher current={record} /> : null}
      {record ? (
        <ChildProfile key={record} id={record} />
      ) : surface === 'parent' ? (
        <MyChildren />
      ) : (
        <ChildList />
      )}
    </ViewerProvider>
  );
}
