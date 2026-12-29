import { cookies } from 'next/headers';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import { Log } from './log';

/** The log, which knows who is looking because its photos ask for it. */
export async function QuickLog() {
  const roles = sessionFrom(await cookies())?.roles ?? [];
  return (
    <ViewerProvider surface="teacher" roles={roles}>
      <Log />
    </ViewerProvider>
  );
}
