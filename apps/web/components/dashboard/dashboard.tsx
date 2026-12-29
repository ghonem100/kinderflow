import { cookies } from 'next/headers';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import { ManagerDashboard } from './manager';
import { OwnerDashboard } from './owner';

/** The first page of the console. An owner sees the business, a branch manager the day. */
export async function Dashboard() {
  const roles = sessionFrom(await cookies())?.roles ?? [];
  return (
    <ViewerProvider surface="console" roles={roles}>
      {roles.includes('OWNER') ? <OwnerDashboard /> : <ManagerDashboard />}
    </ViewerProvider>
  );
}
