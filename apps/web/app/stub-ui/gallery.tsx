'use client';

import { Button, Input, STATUS, Skeleton, StatusBadge, Toaster, toast } from '@kf/ui';
import type { StatusEnum } from '@kf/ui';
import { Save } from 'lucide-react';
import { useState } from 'react';

const COPY = {
  ar: {
    save: 'حفظ التغييرات',
    fee: 'الرسوم الشهرية',
    helper: 'تُحسب من أول الشهر',
    error: 'أدخل مبلغًا أكبر من صفر',
    required: 'مطلوب',
    phone: 'رقم الهاتف',
    currency: 'ج.م',
    disabled: 'غير متاح',
    toast: 'تم الحفظ',
    toasts: 'التنبيهات',
    close: 'إغلاق',
  },
  en: {
    save: 'Save changes',
    fee: 'Monthly fee',
    helper: 'Counted from the first of the month',
    error: 'Enter an amount above zero',
    required: 'required',
    phone: 'Phone number',
    currency: 'EGP',
    disabled: 'Unavailable',
    toast: 'Saved',
    toasts: 'Notifications',
    close: 'Close',
  },
} as const;

const VARIANTS = ['primary', 'secondary', 'ghost', 'destructive', 'kiosk', 'ai'] as const;

interface GalleryProps {
  readonly theme: 'light' | 'dark';
  readonly locale: 'ar' | 'en';
}

export function Gallery({ theme, locale }: GalleryProps) {
  const copy = COPY[locale];
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  const [loading, setLoading] = useState(false);

  return (
    <section
      aria-label={`${theme} ${locale}`}
      data-testid={`${theme}-${locale}`}
      lang={locale}
      dir={dir}
      className={`${theme} flex flex-col gap-6 bg-app p-6 font-sans text-body text-primary`}
    >
      <div className="flex flex-wrap items-center gap-3">
        {VARIANTS.map((variant) => (
          <Button key={variant} variant={variant} icon={<Save />} loading={loading}>
            {copy.save}
          </Button>
        ))}
        <Button disabled>{copy.disabled}</Button>
      </div>
      <div className="flex gap-3">
        <Button variant="secondary" onClick={() => setLoading((value) => !value)}>
          loading
        </Button>
        <Button variant="secondary" onClick={() => toast.success(copy.toast)}>
          toast
        </Button>
      </div>
      <div className="flex max-w-form flex-col gap-4">
        <Input label={copy.fee} helper={copy.helper} suffix={copy.currency} inputMode="decimal" />
        <Input label={copy.fee} error={copy.error} requiredText={copy.required} defaultValue="0" />
        <Input label={copy.phone} prefix="+20" type="tel" dir="ltr" />
        <Input label={copy.fee} disabled />
      </div>
      {Object.entries(STATUS).map(([name, values]) => (
        <div key={name} className="flex flex-wrap gap-2">
          {Object.keys(values).map((value) => (
            <StatusBadge
              key={value}
              of={name as StatusEnum}
              value={value as never}
              locale={locale}
            />
          ))}
        </div>
      ))}
      <Skeleton className="h-8 w-1/2" />
      {theme === 'light' && locale === 'ar' ? (
        <Toaster label={copy.toasts} closeLabel={copy.close} dir={dir} />
      ) : null}
    </section>
  );
}
