import type { SectionId, Surface } from './surfaces';

/** Arabic copy. KF-S0-FE-004 moves it into the `ar` and `en` catalogs. */
export const SECTION_LABEL: Readonly<Record<SectionId, string>> = {
  dashboard: 'لوحة المتابعة',
  branches: 'الفروع',
  classrooms: 'الفصول',
  children: 'الأطفال',
  attendance: 'الحضور',
  incidents: 'الحوادث',
  staff: 'الموظفون',
  billing: 'الفوترة',
  invoices: 'الفواتير',
  payments: 'المدفوعات',
  'fee-plans': 'خطط الرسوم',
  aging: 'أعمار الديون',
  exports: 'التصدير',
  analytics: 'التقارير',
  messages: 'الرسائل',
  approvals: 'الموافقات',
  admissions: 'القبول',
  settings: 'الإعدادات',
  audit: 'سجل التدقيق',
  subscription: 'الاشتراك',
  today: 'اليوم',
  log: 'تسجيل',
  reports: 'التقارير',
  inbox: 'الوارد',
  feed: 'يوميات',
  more: 'المزيد',
  gate: 'البوابة',
  tenants: 'الحضانات',
  health: 'حالة النظام',
  flags: 'خصائص التشغيل',
  'break-glass': 'وصول الطوارئ',
};

export const SURFACE_LABEL: Readonly<Record<Surface, string>> = {
  console: 'لوحة الإدارة',
  teacher: 'تطبيق المعلمة',
  parent: 'تطبيق ولي الأمر',
  gate: 'وضع البوابة',
  platform: 'إدارة المنصة',
};
