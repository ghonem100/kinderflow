import { cookies } from 'next/headers';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import type { Surface } from '@/lib/surfaces';
import { Conversations } from './list';
import { Thread } from './thread';

/** The messages section of a surface: the conversations, or one of them. */
export async function MessageSection({
  surface,
  record,
}: {
  surface: Surface;
  record: string | null;
}) {
  const roles = sessionFrom(await cookies())?.roles ?? [];
  return (
    <ViewerProvider surface={surface} roles={roles}>
      {record ? <Thread key={record} id={record} /> : <Conversations />}
    </ViewerProvider>
  );
}
