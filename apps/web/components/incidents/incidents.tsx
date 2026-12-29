import { cookies } from 'next/headers';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import type { Surface } from '@/lib/surfaces';
import { Incidents } from './list';
import { IncidentRecord } from './record';

/** The incidents section of a surface: the list, or one record. */
export async function IncidentSection({
  surface,
  record,
}: {
  surface: Surface;
  record: string | null;
}) {
  const roles = sessionFrom(await cookies())?.roles ?? [];
  return (
    <ViewerProvider surface={surface} roles={roles}>
      {record ? <IncidentRecord key={record} id={record} /> : <Incidents />}
    </ViewerProvider>
  );
}
