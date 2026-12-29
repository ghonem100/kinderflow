import { cookies } from 'next/headers';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import { AuditEntries } from './entries';

export async function AuditLog() {
  const roles = sessionFrom(await cookies())?.roles ?? [];
  return (
    <ViewerProvider surface="console" roles={roles}>
      <AuditEntries />
    </ViewerProvider>
  );
}
