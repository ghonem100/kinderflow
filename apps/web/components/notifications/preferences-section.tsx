import { cookies } from 'next/headers';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import type { Surface } from '@/lib/surfaces';
import { PreferencesPage } from './preferences';

export async function Preferences({ surface }: { surface: Surface }) {
  const roles = sessionFrom(await cookies())?.roles ?? [];
  return (
    <ViewerProvider surface={surface} roles={roles}>
      <PreferencesPage />
    </ViewerProvider>
  );
}
