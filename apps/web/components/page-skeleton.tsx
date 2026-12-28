import { Skeleton } from '@kf/ui';
import { useTranslations } from 'next-intl';

/**
 * The loading convention (Blueprint §2): each route's `loading.tsx` mirrors the
 * layout it stands in for, with no full-page spinner. This mirrors SectionPage.
 */
export function PageSkeleton() {
  const t = useTranslations('shell');
  return (
    <div role="status" aria-label={t('loading')}>
      <Skeleton className="h-8 w-1/3" />
      <Skeleton className="mt-3 h-5 w-2/3" />
    </div>
  );
}
