import { cookies } from 'next/headers';
import { ViewerProvider } from '@/components/roles';
import { SectionPage } from '@/components/section-page';
import { sessionFrom } from '@/lib/session';
import { ManagerDashboard } from './manager';

/** The first page of the console. An owner sees the business, a branch manager the day. */
export async function Dashboard() {
  const roles = sessionFrom(await cookies())?.roles ?? [];
  if (roles.includes('OWNER')) return <SectionPage section="dashboard" />;
  return (
    <ViewerProvider surface="console" roles={roles}>
      <ManagerDashboard />
    </ViewerProvider>
  );
}
