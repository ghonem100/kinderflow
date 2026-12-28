import { useTranslations } from 'next-intl';

export const MAIN_ID = 'main';

export function SkipLink() {
  const t = useTranslations('shell');
  return (
    <a
      href={`#${MAIN_ID}`}
      className="focus-ring sr-only rounded-md bg-surface text-primary-600 shadow-2 focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-toast focus:px-4 focus:py-3"
    >
      {t('skipToContent')}
    </a>
  );
}
