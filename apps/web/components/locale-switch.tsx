'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { localeCookie } from '@/lib/locale-cookie';

/** Names the other language in that language, so its readers can find it. */
export function LocaleSwitch() {
  const t = useTranslations('shell');
  const router = useRouter();
  const target = useLocale() === 'ar' ? 'en' : 'ar';

  const change = () => {
    document.cookie = localeCookie(target);
    router.refresh();
  };

  return (
    <button
      type="button"
      lang={target}
      onClick={change}
      className="focus-ring min-h-touch shrink-0 rounded-md px-3 text-body-sm font-medium"
    >
      {t('switchLanguage')}
    </button>
  );
}
