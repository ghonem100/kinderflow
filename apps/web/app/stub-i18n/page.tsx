import { formatDate, formatDateTime, formatPercent } from '@kf/i18n';
import { Badge, Input } from '@kf/ui';
import { ChevronLeft, CircleCheck } from 'lucide-react';
import { useLocale } from 'next-intl';
import { notFound } from 'next/navigation';
import { LocaleSwitch } from '@/components/locale-switch';
import { Money } from '@/components/money';
import { isStubAuthEnabled } from '@/lib/session';

/** Stands in for what users type: each value keeps its own direction. */
const NOTES = [
  { id: 'ar-with-latin', text: 'لعب عمر بجهاز iPad لمدة 20 دقيقة ثم نام.' },
  { id: 'en-with-arabic', text: 'Omar played with مريم before lunch.' },
] as const;

const NAMES = ['عمر خالد', 'Sarah Johnson', 'مريم (Mariam)'] as const;
const MOMENT = '2026-07-18T04:42:00Z';

/**
 * The right-to-left proof page (KF-S0-FE-004). The browser tests switch its
 * language and measure where things land. 404 unless the development flag is on.
 */
export default function StubI18nPage() {
  const locale = useLocale();
  if (!isStubAuthEnabled()) notFound();

  return (
    <main className="mx-auto flex max-w-form flex-col gap-6 p-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-h1 font-semibold">{locale === 'ar' ? 'صفحة الإثبات' : 'Proof page'}</h1>
        <LocaleSwitch />
      </div>

      <section className="flex flex-col gap-3" data-testid="notes">
        {NOTES.map(({ id, text }) => (
          <p key={id} data-testid={id} dir="auto" className="rounded-md bg-surface p-4 shadow-1">
            {text}
          </p>
        ))}
      </section>

      <ul className="flex flex-col gap-2" data-testid="roster">
        {NAMES.map((name) => (
          <li key={name} className="flex items-center gap-3 border-b border-default py-2">
            <ChevronLeft aria-hidden className="size-5 ltr:-scale-x-100" />
            <bdi className="flex-1">{name}</bdi>
            <Badge tone="success" icon={CircleCheck}>
              {locale === 'ar' ? 'حاضر' : 'Present'}
            </Badge>
          </li>
        ))}
      </ul>

      <table className="w-full">
        <tbody>
          {[150000, 2000050, -7525].map((amount) => (
            <tr key={amount} className="border-b border-default">
              <th scope="row" className="py-2 text-start font-regular">
                {formatDate(MOMENT, locale)}
              </th>
              <td className="py-2 text-end">
                <Money value={{ amount_minor: amount, currency: 'EGP' }} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <p data-testid="moment">
        {formatDateTime(MOMENT, locale)} · {formatPercent(0.87, locale)}
      </p>
      <Input
        label={locale === 'ar' ? 'اسم الطفل' : 'Child name'}
        defaultValue="Omar خالد"
        dir="auto"
      />
    </main>
  );
}
