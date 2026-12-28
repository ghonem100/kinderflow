'use client';

import { Button } from '@kf/ui';
import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';

export function BackButton({ onBack }: { onBack: () => void }) {
  const t = useTranslations('gate');
  return (
    <Button
      variant="secondary"
      icon={<ArrowRight className="ltr:rotate-180" />}
      className="min-h-touch-lg self-start"
      onClick={onBack}
    >
      {t('back')}
    </Button>
  );
}
