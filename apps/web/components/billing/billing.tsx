import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { ViewerProvider } from '@/components/roles';
import { SectionPage } from '@/components/section-page';
import { sessionFrom } from '@/lib/session';
import type { SectionId, Surface } from '@/lib/surfaces';
import { CreditNotes } from './credit-notes';
import { CycleRun } from './cycle';
import { Aging, BillingHome } from './home';
import { InvoiceRecord } from './invoice';
import { Invoices } from './invoices';
import { FamilyPayments } from './family';
import { Payments } from './payments';
import { FeePlans } from './plans';
import { Receipt } from './receipt';
import { RecordPayment } from './record-payment';

/** The sections of a surface that are about money. */
export const BILLING_SECTIONS: readonly SectionId[] = [
  'billing',
  'invoices',
  'payments',
  'record-payment',
  'fee-plans',
  'aging',
  'cycle',
  'credit-notes',
];

export async function BillingSection({
  surface,
  section,
  record,
}: {
  surface: Surface;
  section: SectionId;
  record: string | null;
}) {
  const roles = sessionFrom(await cookies())?.roles ?? [];
  const page = (): ReactNode => {
    switch (section) {
      case 'invoices':
        if (record) return <InvoiceRecord key={record} id={record} />;
        return surface === 'parent' ? <FamilyPayments /> : <Invoices />;
      case 'payments':
        if (record) return <Receipt key={record} id={record} />;
        return surface === 'parent' ? <FamilyPayments /> : <Payments />;
      case 'record-payment':
        return <RecordPayment />;
      case 'fee-plans':
        return <FeePlans />;
      case 'aging':
        return <Aging />;
      case 'cycle':
        return <CycleRun />;
      case 'credit-notes':
        return <CreditNotes />;
      case 'billing':
        return <BillingHome />;
      default:
        return <SectionPage section={section} />;
    }
  };
  return (
    <ViewerProvider surface={surface} roles={roles}>
      {page()}
    </ViewerProvider>
  );
}
