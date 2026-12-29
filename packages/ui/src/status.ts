import {
  Archive,
  Baby,
  Ban,
  Bandage,
  Banknote,
  Bell,
  BellRing,
  BookOpen,
  Bus,
  CheckCheck,
  Circle,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CirclePause,
  CirclePlus,
  CircleX,
  ClipboardList,
  Clock,
  CloudUpload,
  Copy,
  Ellipsis,
  Eye,
  FilePen,
  HeartPulse,
  Hourglass,
  IdCard,
  Image,
  Images,
  Landmark,
  LoaderCircle,
  Lock,
  LogIn,
  LogOut,
  Mail,
  MessageSquare,
  Moon,
  OctagonAlert,
  Package,
  Palette,
  Pill,
  ReceiptText,
  Scale,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smile,
  Sparkles,
  StickyNote,
  Syringe,
  Thermometer,
  Trash2,
  TriangleAlert,
  Undo2,
  UserPlus,
  UserRound,
  Utensils,
  type LucideIcon,
} from 'lucide-react';
import type { ENUMS } from '@kf/contracts';

/**
 * The single table of status presentation (Design §05): one color, icon and
 * label per domain enum value. `satisfies` makes a new or renamed value in
 * `@kf/contracts` a compile error here, and the test repeats the check at run
 * time.
 *
 * Categories, such as a payment method, are neutral: color means state.
 */
export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'ai';

export interface StatusPresentation {
  readonly tone: StatusTone;
  readonly icon: LucideIcon;
  readonly ar: string;
  readonly en: string;
}

export type StatusEnum = keyof typeof ENUMS;
export type StatusValue<E extends StatusEnum> = (typeof ENUMS)[E][number];

const as = (tone: StatusTone, icon: LucideIcon, ar: string, en: string): StatusPresentation => ({
  tone,
  icon,
  ar,
  en,
});

export const STATUS = {
  LifecycleStatus: {
    PROVISIONING: as('info', LoaderCircle, 'قيد التجهيز', 'Provisioning'),
    ACTIVE: as('success', CircleCheck, 'نشط', 'Active'),
    PAST_DUE: as('warning', Clock, 'متأخر السداد', 'Past due'),
    SUSPENDED: as('danger', Ban, 'موقوف', 'Suspended'),
    PENDING_DELETION: as('danger', Hourglass, 'بانتظار الحذف', 'Pending deletion'),
    DELETED: as('neutral', Trash2, 'محذوف', 'Deleted'),
  },
  ChildStatus: {
    ADMITTED: as('info', UserPlus, 'مقبول', 'Admitted'),
    ENROLLED: as('success', CircleCheck, 'مسجّل', 'Enrolled'),
    PAUSED: as('warning', CirclePause, 'متوقف مؤقتًا', 'Paused'),
    WITHDRAWN: as('neutral', LogOut, 'منسحب', 'Withdrawn'),
    ARCHIVED_RETENTION: as('neutral', Archive, 'مؤرشف', 'Archived'),
    PURGED: as('neutral', Trash2, 'محذوف نهائيًا', 'Purged'),
  },
  InvoiceStatus: {
    DRAFT: as('neutral', FilePen, 'مسودة', 'Draft'),
    ISSUED: as('info', Send, 'صادرة', 'Issued'),
    PARTIALLY_PAID: as('warning', CircleDashed, 'مدفوعة جزئيًا', 'Partially paid'),
    PAID: as('success', CircleCheck, 'مدفوعة', 'Paid'),
    OVERDUE: as('danger', CircleAlert, 'متأخرة', 'Overdue'),
    CREDIT_ADJUSTED: as('info', Undo2, 'معدّلة بإشعار دائن', 'Credit adjusted'),
    CLOSED: as('neutral', Lock, 'مغلقة', 'Closed'),
  },
  PaymentMethod: {
    CASH: as('neutral', Banknote, 'نقدي', 'Cash'),
    BANK_TRANSFER: as('neutral', Landmark, 'تحويل بنكي', 'Bank transfer'),
    CHEQUE: as('neutral', ReceiptText, 'شيك', 'Cheque'),
    OTHER: as('neutral', Ellipsis, 'أخرى', 'Other'),
  },
  FeeComponentType: {
    TUITION: as('neutral', BookOpen, 'الرسوم الدراسية', 'Tuition'),
    REGISTRATION: as('neutral', UserPlus, 'رسوم التسجيل', 'Registration'),
    MEALS: as('neutral', Utensils, 'الوجبات', 'Meals'),
    TRANSPORT: as('neutral', Bus, 'المواصلات', 'Transport'),
    ACTIVITIES: as('neutral', Palette, 'الأنشطة', 'Activities'),
    OTHER: as('neutral', Ellipsis, 'أخرى', 'Other'),
  },
  FeePeriod: {
    MONTHLY: as('neutral', Clock, 'شهريًا', 'Monthly'),
    YEARLY: as('neutral', Clock, 'سنويًا', 'Yearly'),
    ONCE: as('neutral', Circle, 'مرة واحدة', 'Once'),
  },
  DiscountRuleType: {
    SIBLING: as('neutral', UserRound, 'خصم الإخوة', 'Sibling discount'),
    PERCENTAGE: as('neutral', Scale, 'نسبة مئوية', 'Percentage'),
    FIXED: as('neutral', Banknote, 'مبلغ ثابت', 'Fixed amount'),
  },
  InvoiceKind: {
    CYCLE: as('neutral', ReceiptText, 'فاتورة شهرية', 'Monthly invoice'),
    PENALTY: as('neutral', Clock, 'غرامة تأخير', 'Late fee'),
  },
  InvoiceLineType: {
    TUITION: as('neutral', BookOpen, 'الرسوم الدراسية', 'Tuition'),
    REGISTRATION: as('neutral', UserPlus, 'رسوم التسجيل', 'Registration'),
    MEALS: as('neutral', Utensils, 'الوجبات', 'Meals'),
    TRANSPORT: as('neutral', Bus, 'المواصلات', 'Transport'),
    ACTIVITIES: as('neutral', Palette, 'الأنشطة', 'Activities'),
    OTHER: as('neutral', Ellipsis, 'أخرى', 'Other'),
    DISCOUNT: as('neutral', Undo2, 'خصم', 'Discount'),
    ADJUSTMENT: as('neutral', FilePen, 'تعديل', 'Adjustment'),
    PENALTY: as('neutral', Clock, 'غرامة تأخير', 'Late fee'),
  },
  InvoiceRunStatus: {
    QUEUED: as('info', Hourglass, 'بانتظار البدء', 'Queued'),
    RUNNING: as('info', LoaderCircle, 'قيد التنفيذ', 'Running'),
    COMPLETED: as('success', CircleCheck, 'اكتمل', 'Completed'),
    FAILED: as('danger', CircleX, 'لم يكتمل', 'Failed'),
  },
  CreditNoteStatus: {
    PENDING: as('warning', Hourglass, 'بانتظار الموافقة', 'Waiting for approval'),
    APPROVED: as('success', CircleCheck, 'معتمد', 'Approved'),
    REJECTED: as('neutral', CircleX, 'مرفوض', 'Rejected'),
  },
  LateFeeType: {
    FLAT: as('neutral', Banknote, 'مبلغ ثابت', 'Flat amount'),
    PERCENTAGE: as('neutral', Scale, 'نسبة من المتبقي', 'Percentage of what is open'),
  },
  ActivityType: {
    MEAL: as('neutral', Utensils, 'وجبة', 'Meal'),
    NAP: as('neutral', Moon, 'نوم', 'Nap'),
    DIAPER: as('neutral', Baby, 'تغيير حفاض', 'Diaper'),
    MOOD: as('neutral', Smile, 'المزاج', 'Mood'),
    LEARNING: as('neutral', BookOpen, 'تعلّم', 'Learning'),
    NOTE: as('neutral', StickyNote, 'ملاحظة', 'Note'),
    MEDICATION_ADMIN: as('neutral', Pill, 'إعطاء دواء', 'Medication given'),
  },
  IncidentSeverity: {
    MINOR: as('warning', TriangleAlert, 'بسيط', 'Minor'),
    SERIOUS: as('danger', OctagonAlert, 'خطير', 'Serious'),
  },
  IncidentStatus: {
    FILED: as('warning', FilePen, 'مُبلَّغ عنه', 'Filed'),
    UNDER_REVIEW: as('warning', Search, 'قيد المراجعة', 'Under review'),
    APPROVED: as('success', CircleCheck, 'معتمد', 'Approved'),
    NOTIFIED: as('info', Bell, 'تم إبلاغ ولي الأمر', 'Guardian notified'),
    ACKNOWLEDGED: as('success', CheckCheck, 'تم الاطلاع', 'Acknowledged'),
    CLOSED: as('neutral', Lock, 'مغلق', 'Closed'),
  },
  IncidentType: {
    FALL: as('neutral', TriangleAlert, 'سقوط', 'Fall'),
    INJURY: as('neutral', Bandage, 'إصابة', 'Injury'),
    BITE: as('neutral', Bandage, 'عضّة', 'Bite'),
    ALLERGY: as('neutral', Thermometer, 'حساسية', 'Allergy'),
    ILLNESS: as('neutral', Thermometer, 'مرض', 'Illness'),
    BEHAVIOR: as('neutral', Smile, 'سلوك', 'Behaviour'),
    OTHER: as('neutral', Ellipsis, 'أخرى', 'Other'),
  },
  IncidentContactOutcome: {
    REACHED: as('success', CircleCheck, 'تم الرد', 'Reached'),
    MISSED: as('warning', CircleX, 'لم يتم الرد', 'No answer'),
  },
  ConversationKind: {
    TEACHER: as('neutral', BookOpen, 'المعلمة', 'Teacher'),
    OFFICE: as('neutral', Landmark, 'إدارة الفرع', 'Branch office'),
  },
  ReportStatus: {
    EMPTY: as('neutral', Circle, 'فارغ', 'Empty'),
    DRAFTING: as('ai', LoaderCircle, 'جارٍ إعداد المسودة', 'Drafting'),
    PENDING_REVIEW: as('ai', Eye, 'بانتظار المراجعة', 'Pending review'),
    APPROVED: as('success', CircleCheck, 'معتمد', 'Approved'),
    PUBLISHED: as('success', Send, 'منشور', 'Published'),
  },
  ReportSource: {
    TEMPLATE: as('neutral', ClipboardList, 'من الأنشطة المسجّلة', 'From the logged activities'),
    AI: as('ai', Sparkles, 'مسودة بالذكاء الاصطناعي', 'AI draft'),
    EDITED: as('neutral', FilePen, 'عدّلها شخص', 'Edited by a person'),
  },
  AttendanceDirection: {
    CHECK_IN: as('success', LogIn, 'وصول', 'Check-in'),
    CHECK_OUT: as('neutral', LogOut, 'انصراف', 'Check-out'),
  },
  SyncStatus: {
    APPLIED: as('success', CircleCheck, 'سُجّل', 'Recorded'),
    DUPLICATE: as('neutral', Copy, 'مكرر', 'Duplicate'),
    PENDING_REVIEW: as('warning', Eye, 'بانتظار المراجعة', 'Pending review'),
    REJECTED: as('danger', CircleX, 'مرفوض', 'Rejected'),
  },
  NotificationChannel: {
    IN_APP: as('neutral', Bell, 'داخل التطبيق', 'In the app'),
    PUSH: as('neutral', BellRing, 'إشعار فوري', 'Push'),
    EMAIL: as('neutral', Mail, 'بريد إلكتروني', 'Email'),
    SMS: as('neutral', MessageSquare, 'رسالة نصية', 'Text message'),
  },
  NotificationStatus: {
    PENDING: as('warning', Clock, 'بانتظار الإرسال', 'Pending'),
    SENT: as('info', Send, 'أُرسل', 'Sent'),
    DELIVERED: as('success', CheckCheck, 'تم التسليم', 'Delivered'),
    FAILED: as('danger', CircleX, 'تعذّر الإرسال', 'Failed'),
  },
  ConsentType: {
    PHOTO_INTERNAL: as('neutral', Image, 'صور داخل الحضانة', 'Internal photos'),
    PHOTO_GROUP: as('neutral', Images, 'صور جماعية', 'Group photos'),
    DATA_PROCESSING: as('neutral', ShieldCheck, 'معالجة البيانات', 'Data processing'),
  },
  EmploymentStatus: {
    ONBOARDED: as('info', UserPlus, 'تم التعيين', 'Onboarded'),
    ACTIVE: as('success', CircleCheck, 'على رأس العمل', 'Active'),
    SUSPENDED: as('warning', CirclePause, 'موقوف', 'Suspended'),
    TERMINATED: as('neutral', LogOut, 'انتهت الخدمة', 'Terminated'),
  },
  MediaStatus: {
    UPLOADING: as('info', CloudUpload, 'جارٍ الرفع', 'Uploading'),
    PROCESSING: as('info', LoaderCircle, 'قيد المعالجة', 'Processing'),
    READY: as('success', CircleCheck, 'جاهز', 'Ready'),
    QUARANTINED: as('danger', ShieldAlert, 'محجوز للفحص', 'Quarantined'),
    PURGED: as('neutral', Trash2, 'محذوف نهائيًا', 'Purged'),
  },
  PlanCode: {
    SMALL: as('neutral', Package, 'صغيرة', 'Small'),
    MEDIUM: as('neutral', Package, 'متوسطة', 'Medium'),
    LARGE: as('neutral', Package, 'كبيرة', 'Large'),
  },
  BranchStatus: {
    ACTIVE: as('success', CircleCheck, 'نشط', 'Active'),
    ARCHIVED: as('neutral', Archive, 'مؤرشف', 'Archived'),
  },
  ClassroomStatus: {
    DRAFT: as('neutral', FilePen, 'مسودة', 'Draft'),
    ACTIVE: as('success', CircleCheck, 'نشط', 'Active'),
    ARCHIVED: as('neutral', Archive, 'مؤرشف', 'Archived'),
  },
  SubscriptionStatus: {
    ACTIVE: as('success', CircleCheck, 'سارٍ', 'Active'),
    ENDED: as('neutral', Lock, 'منتهٍ', 'Ended'),
  },
  UserStatus: {
    INVITED: as('info', Send, 'مدعوّ', 'Invited'),
    ACTIVE: as('success', CircleCheck, 'نشط', 'Active'),
    LOCKED: as('danger', Lock, 'مقفل', 'Locked'),
    DEACTIVATED: as('neutral', Ban, 'معطّل', 'Deactivated'),
  },
  MfaType: {
    TOTP: as('neutral', ShieldCheck, 'تطبيق مصادقة', 'Authenticator app'),
  },
  GuardianRelationship: {
    MOTHER: as('neutral', UserRound, 'الأم', 'Mother'),
    FATHER: as('neutral', UserRound, 'الأب', 'Father'),
    GRANDPARENT: as('neutral', UserRound, 'الجد أو الجدة', 'Grandparent'),
    SIBLING: as('neutral', UserRound, 'أخ أو أخت', 'Sibling'),
    RELATIVE: as('neutral', UserRound, 'قريب', 'Relative'),
    LEGAL_GUARDIAN: as('neutral', Scale, 'وصي قانوني', 'Legal guardian'),
    OTHER: as('neutral', Ellipsis, 'أخرى', 'Other'),
  },
  MedicalRecordCategory: {
    ALLERGY: as('danger', TriangleAlert, 'حساسية', 'Allergy'),
    CONDITION: as('warning', HeartPulse, 'حالة صحية', 'Condition'),
    DIET: as('neutral', Utensils, 'نظام غذائي', 'Diet'),
    OTHER: as('neutral', StickyNote, 'أخرى', 'Other'),
  },
  MedicationAuthorizationStatus: {
    PENDING: as('warning', Clock, 'بانتظار الموافقة', 'Pending approval'),
    APPROVED: as('success', CircleCheck, 'معتمد', 'Approved'),
    REVOKED: as('neutral', Ban, 'ملغى', 'Revoked'),
  },
  ChildDocumentType: {
    BIRTH_CERTIFICATE: as('neutral', Baby, 'شهادة ميلاد', 'Birth certificate'),
    VACCINATION_RECORD: as('neutral', Syringe, 'سجل التطعيمات', 'Vaccination record'),
    IDENTITY: as('neutral', IdCard, 'إثبات هوية', 'Identity document'),
    MEDICAL_REPORT: as('neutral', HeartPulse, 'تقرير طبي', 'Medical report'),
    CONTRACT: as('neutral', FilePen, 'عقد', 'Contract'),
    OTHER: as('neutral', StickyNote, 'أخرى', 'Other'),
  },
  AttendanceDayStatus: {
    OPEN: as('info', Clock, 'مفتوح', 'Open'),
    CLOSED: as('neutral', Lock, 'مغلق', 'Closed'),
  },
  AttendanceAmendmentKind: {
    ADD: as('info', CirclePlus, 'إضافة', 'Added'),
    CORRECT: as('info', FilePen, 'تصحيح', 'Corrected'),
    VOID: as('neutral', Trash2, 'إلغاء', 'Voided'),
    REVIEW: as('neutral', Search, 'مراجعة', 'Reviewed'),
  },
  AttendanceAmendmentStatus: {
    PENDING: as('warning', Clock, 'بانتظار الموافقة', 'Pending approval'),
    APPROVED: as('success', CircleCheck, 'معتمد', 'Approved'),
    REJECTED: as('danger', CircleX, 'مرفوض', 'Rejected'),
  },
  NotificationCategory: {
    SAFETY: as('danger', ShieldAlert, 'السلامة', 'Safety'),
    ATTENDANCE: as('neutral', Clock, 'الحضور والانصراف', 'Attendance'),
    REPORTS: as('neutral', FilePen, 'التقارير اليومية', 'Daily reports'),
    INCIDENTS: as('neutral', TriangleAlert, 'الحوادث', 'Incidents'),
    MESSAGES: as('neutral', Send, 'الرسائل', 'Messages'),
    ANNOUNCEMENTS: as('neutral', Bell, 'الإعلانات', 'Announcements'),
    BILLING: as('neutral', ReceiptText, 'الفواتير والمدفوعات', 'Invoices and payments'),
    SECURITY: as('warning', ShieldAlert, 'أمان الحضانة', 'Security'),
  },
} as const satisfies {
  readonly [E in StatusEnum]: Readonly<Record<StatusValue<E>, StatusPresentation>>;
};
