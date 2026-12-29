import type { Locale } from './locale.js';

/**
 * What a push notification says, by the event it is about. Apart from the other
 * messages, because the service worker carries them to every phone.
 *
 * A locked phone shows these to whoever looks at it. None may name a child.
 */
const ar = {
  ReportPublished: 'تقرير يومي جديد',
  ChildCheckedIn: 'سُجّل الوصول إلى الحضانة',
  ChildCheckedOut: 'سُجّل الانصراف من الحضانة',
  LatePickupFlagged: 'سُجّل تأخر في الاستلام',
  MedicationAdministered: 'أُعطي دواء في الحضانة',
  UnauthorizedPickupAttempted: 'تنبيه سلامة: افتح التطبيق الآن',
  IncidentFiled: 'سُجّل حادث وينتظر المراجعة',
  IncidentApproved: 'حدث أمر في الحضانة يجب أن تعرفه. افتح التطبيق.',
  IncidentAcknowledged: 'اطّلعت الأسرة على تفاصيل الحادث',
  MessageSent: 'رسالة جديدة',
  AnnouncementPublished: 'إعلان جديد من الحضانة',
  DataExported: 'صُدّرت بيانات من الحضانة',
  InvoiceIssued: 'فاتورة جديدة من الحضانة',
  InvoiceOverdue: 'فاتورة تجاوزت موعد سدادها',
  PaymentRecorded: 'سُجّلت دفعتك في الحضانة',
  CreditIssued: 'خُصم مبلغ من فاتورة',
  TenantExportCompleted: 'صُدّرت نسخة كاملة من بيانات الحضانة',
  BreakGlassAccessed: 'فريق KinderFlow فتح بيانات الحضانة للقراءة',
  general: 'لديك إشعار جديد من الحضانة',
};
const en: typeof ar = {
  ReportPublished: 'A new daily report',
  ChildCheckedIn: 'Arrival at the nursery recorded',
  ChildCheckedOut: 'Departure from the nursery recorded',
  LatePickupFlagged: 'A late pickup was recorded',
  MedicationAdministered: 'Medicine was given at the nursery',
  UnauthorizedPickupAttempted: 'Safety alert: open the app now',
  IncidentFiled: 'An incident waits for review',
  IncidentApproved: 'Something happened at the nursery that you should know. Open the app.',
  IncidentAcknowledged: 'The family has read about the incident',
  MessageSent: 'A new message',
  AnnouncementPublished: 'A new announcement from the nursery',
  DataExported: 'Data of the nursery was exported',
  InvoiceIssued: 'A new invoice from the nursery',
  InvoiceOverdue: 'An invoice is past its due date',
  PaymentRecorded: 'Your payment was recorded',
  CreditIssued: 'Something was taken off an invoice',
  TenantExportCompleted: 'All data of the nursery was exported',
  BreakGlassAccessed: 'KinderFlow staff opened the data of the nursery',
  general: 'A new notification from the nursery',
};
const TEXTS: Readonly<Record<Locale, typeof ar>> = { ar, en };

export const pushText = (type: unknown, locale: Locale): string => {
  const texts = TEXTS[locale];
  return typeof type === 'string' && Object.hasOwn(texts, type)
    ? texts[type as keyof typeof ar]
    : texts.general;
};
