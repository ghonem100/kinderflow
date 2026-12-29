import { cookies } from 'next/headers';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import { AnalyticsPage } from './page';

/** The pages behind the figures of the first page. */
export async function Analytics() {
  const roles = sessionFrom(await cookies())?.roles ?? [];
  return (
    <ViewerProvider surface="console" roles={roles}>
      <AnalyticsPage />
    </ViewerProvider>
  );
}
