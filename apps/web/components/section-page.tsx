import { useTranslations } from 'next-intl';
import type { SectionId } from '@/lib/surfaces';

/** Stands in for a section until the task that owns it replaces the route. */
export function SectionPage({ section }: { section: SectionId }) {
  const t = useTranslations();
  return (
    <>
      <h1 className="text-h1 font-semibold">{t(`sections.${section}`)}</h1>
      <p className="mt-2 text-secondary">{t('shell.empty')}</p>
    </>
  );
}
