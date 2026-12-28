import { cookies } from 'next/headers';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import { AdmissionWizard } from './wizard';

export async function Admission() {
  const session = sessionFrom(await cookies());
  if (!session) return null;
  return (
    <ViewerProvider surface="console" roles={session.roles}>
      <AdmissionWizard userId={session.userId} />
    </ViewerProvider>
  );
}
