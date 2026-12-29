import { cookies } from 'next/headers';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import { StaffList } from './list';
import { StaffPage } from './record';

/** The people who work at the nursery (DISC-015): an owner's whole list, a manager's branches. */
export async function StaffSection({ record }: { record: string | null }) {
  const session = sessionFrom(await cookies());
  return (
    <ViewerProvider surface="console" roles={session?.roles ?? []}>
      {record ? (
        <StaffPage key={record} id={record} self={record === session?.userId} />
      ) : (
        <StaffList />
      )}
    </ViewerProvider>
  );
}
