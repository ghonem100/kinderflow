import { useTranslations } from 'next-intl';
import { cookies } from 'next/headers';
import { ViewerProvider } from '@/components/roles';
import { sessionFrom } from '@/lib/session';
import { AttendanceTabs } from './tabs';

/** The branch manager's attendance section. */
export async function ManagerAttendance() {
  const roles = sessionFrom(await cookies())?.roles ?? [];
  return (
    <ViewerProvider surface="console" roles={roles}>
      <Title />
      <AttendanceTabs />
    </ViewerProvider>
  );
}

function Title() {
  const t = useTranslations('sections');
  return <h1 className="mb-4 text-h1 font-semibold">{t('attendance')}</h1>;
}
