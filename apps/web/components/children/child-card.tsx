'use client';

import { Button } from '@kf/ui';
import { Printer } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { encode } from 'uqr';
import { Sheet } from '@/components/sheet';
import { childCode } from '@/lib/attendance/search';
import type { Child } from './data';

/** The code that the gate scans, on a parent's phone or on paper. */
export function ChildCard({ child, onClose }: { child: Child; onClose: () => void }) {
  const t = useTranslations('children');
  const locale = useLocale();
  const name = child.name[locale];
  return (
    <Sheet title={t('card')} onClose={onClose}>
      <div className="flex flex-col items-center gap-6">
        <div
          data-print
          // White in the dark theme too: a camera needs the contrast.
          className="light flex w-full max-w-sidebar flex-col items-center gap-4 rounded-lg border border-default bg-surface p-4 text-primary"
        >
          <Code text={childCode(child.id)} label={t('cardCode', { name })} />
          <p className="text-center text-h2 font-semibold">
            <bdi>{name}</bdi>
          </p>
        </div>
        <p className="text-secondary">{t('cardHelp')}</p>
        <Button variant="secondary" icon={<Printer />} onClick={() => window.print()}>
          {t('cardPrint')}
        </Button>
      </div>
    </Sheet>
  );
}

function Code({ text, label }: { text: string; label: string }) {
  const { data, size } = encode(text, { ecc: 'M', border: 2 });
  const path = data
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : '')))
    .join('');
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="w-full"
    >
      <path d={path} fill="currentColor" />
    </svg>
  );
}
