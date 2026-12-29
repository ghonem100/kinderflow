/**
 * The sheets and columns of the workbook that a nursery fills in (KF-S8-PLAT-001). A file may
 * use the Arabic or the English names, in any order. The templates in `apps/web/public/templates`
 * are made from these names, and a test holds them together.
 */
import type { FeeComponentType, FeePeriod, GuardianRelationship } from '@kf/contracts';

export interface Column {
  readonly ar: string;
  readonly en: string;
  /** The column has to be there, and so does its value in every row. */
  readonly required?: true;
}
export type SheetId = 'children' | 'fee_plans';

export const CHILD_COLUMNS = {
  child_name_ar: { ar: 'اسم الطفل بالعربية', en: 'Child name in Arabic', required: true },
  child_name_en: { ar: 'اسم الطفل بالإنجليزية', en: 'Child name in English' },
  date_of_birth: { ar: 'تاريخ الميلاد', en: 'Date of birth', required: true },
  branch: { ar: 'الفرع', en: 'Branch' },
  classroom: { ar: 'الفصل', en: 'Classroom' },
  guardian1_name: { ar: 'اسم ولي الأمر الأول', en: 'First guardian name', required: true },
  guardian1_relationship: {
    ar: 'صلة ولي الأمر الأول',
    en: 'First guardian relationship',
    required: true,
  },
  guardian1_phone: { ar: 'موبايل ولي الأمر الأول', en: 'First guardian mobile', required: true },
  guardian1_email: { ar: 'إيميل ولي الأمر الأول', en: 'First guardian email' },
  guardian2_name: { ar: 'اسم ولي الأمر الثاني', en: 'Second guardian name' },
  guardian2_relationship: { ar: 'صلة ولي الأمر الثاني', en: 'Second guardian relationship' },
  guardian2_phone: { ar: 'موبايل ولي الأمر الثاني', en: 'Second guardian mobile' },
  guardian2_email: { ar: 'إيميل ولي الأمر الثاني', en: 'Second guardian email' },
  allergies: { ar: 'الحساسية', en: 'Allergies' },
  condition: { ar: 'حالة صحية', en: 'Health condition' },
  fee_plan: { ar: 'خطة الرسوم', en: 'Fee plan' },
  fee_starts_on: { ar: 'بداية خطة الرسوم', en: 'Fee plan starts on' },
} as const satisfies Record<string, Column>;
export type ChildColumn = keyof typeof CHILD_COLUMNS;

export const PLAN_COLUMNS = {
  plan_name_ar: { ar: 'اسم الخطة بالعربية', en: 'Plan name in Arabic', required: true },
  plan_name_en: { ar: 'اسم الخطة بالإنجليزية', en: 'Plan name in English' },
  item_name_ar: { ar: 'اسم البند بالعربية', en: 'Item name in Arabic', required: true },
  item_name_en: { ar: 'اسم البند بالإنجليزية', en: 'Item name in English' },
  item_type: { ar: 'نوع البند', en: 'Item type', required: true },
  item_amount: { ar: 'المبلغ بالجنيه', en: 'Amount in EGP', required: true },
  item_period: { ar: 'التكرار', en: 'Billed', required: true },
} as const satisfies Record<string, Column>;
export type PlanColumn = keyof typeof PLAN_COLUMNS;

export const SHEETS = {
  children: { ar: 'الأطفال', en: 'Children', columns: CHILD_COLUMNS },
  fee_plans: { ar: 'خطط الرسوم', en: 'Fee plans', columns: PLAN_COLUMNS },
} as const;

type Words<T extends string> = Readonly<Record<T, readonly string[]>>;

/** What a cell may say for each value. The first two are offered by the templates. */
export const RELATIONSHIPS: Words<GuardianRelationship> = {
  MOTHER: ['الأم', 'Mother', 'أم', 'ام', 'والدة', 'الوالدة', 'mom', 'mum'],
  FATHER: ['الأب', 'Father', 'أب', 'اب', 'والد', 'الوالد', 'dad'],
  GRANDPARENT: [
    'جد أو جدة',
    'Grandparent',
    'جد',
    'الجد',
    'جدة',
    'الجدة',
    'grandmother',
    'grandfather',
  ],
  SIBLING: ['أخ أو أخت', 'Sibling', 'أخ', 'أخت', 'الأخ', 'الأخت', 'brother', 'sister'],
  RELATIVE: ['قريب', 'Relative', 'قريبة', 'عم', 'عمة', 'خال', 'خالة', 'aunt', 'uncle'],
  LEGAL_GUARDIAN: ['وصي قانوني', 'Legal guardian', 'وصي', 'الوصي', 'guardian'],
  OTHER: ['أخرى', 'Other', 'اخرى'],
};
export const ITEM_TYPES: Words<FeeComponentType> = {
  TUITION: ['مصروفات', 'Tuition', 'المصروفات', 'اشتراك'],
  REGISTRATION: ['تسجيل', 'Registration', 'رسوم تسجيل'],
  MEALS: ['وجبات', 'Meals', 'الوجبات'],
  TRANSPORT: ['مواصلات', 'Transport', 'المواصلات', 'باص', 'bus'],
  ACTIVITIES: ['أنشطة', 'Activities', 'الأنشطة'],
  OTHER: ['أخرى', 'Other', 'اخرى'],
};
export const PERIODS: Words<FeePeriod> = {
  MONTHLY: ['شهري', 'Monthly', 'شهريا', 'كل شهر'],
  YEARLY: ['سنوي', 'Yearly', 'سنويا', 'كل سنة', 'annual', 'annually'],
  ONCE: ['مرة واحدة', 'Once', 'مرة', 'one time'],
};
