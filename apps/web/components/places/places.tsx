import { cookies } from 'next/headers';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import { BranchPage, Branches } from './branches';
import { ClassroomPage, Classrooms } from './classrooms';

/** Branches for the owner, and classrooms for whoever runs a branch (Design §06). */
export async function Places({
  section,
  record,
}: {
  section: 'branches' | 'classrooms';
  record: string | null;
}) {
  const roles = sessionFrom(await cookies())?.roles ?? [];
  return (
    <ViewerProvider surface="console" roles={roles}>
      {section === 'branches' ? (
        record ? (
          <BranchPage key={record} id={record} />
        ) : (
          <Branches />
        )
      ) : record ? (
        <ClassroomPage key={record} id={record} />
      ) : (
        <Classrooms />
      )}
    </ViewerProvider>
  );
}
