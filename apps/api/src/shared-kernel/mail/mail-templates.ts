/**
 * The transactional emails, in Arabic and English. Plain sentences and one button:
 * the design system's templates arrive with the notification work in Sprint 5.
 */
import type { NotificationCategory } from '@kf/contracts';

export type MailLocale = 'ar' | 'en';

export interface MailParams {
  readonly invitation: {
    readonly name: string;
    /** Null for platform staff. */
    readonly nursery: Bilingual | null;
    readonly link: string;
  };
  readonly 'password-reset': {
    readonly name: string;
    /** Null for platform staff. Tells apart the accounts of one address. */
    readonly nursery: Bilingual | null;
    readonly link: string;
  };
  readonly 'password-changed': { readonly name: string };
  readonly 'account-locked': { readonly name: string; readonly minutes: number };
  /** The authenticator app of a platform account. */
  readonly 'second-factor-changed': {
    readonly name: string;
    readonly change: 'added' | 'removed';
  };
  readonly 'pickup-list-changed': {
    readonly name: string;
    readonly nursery: Bilingual;
    readonly child: Bilingual;
    /** Who was added, changed, approved or removed. */
    readonly person: string;
    readonly change: 'added' | 'changed' | 'approved' | 'removed';
    /** The nursery has not approved it yet. */
    readonly waiting: boolean;
  };
  readonly 'pickup-refused': {
    readonly name: string;
    readonly nursery: Bilingual;
    readonly child: Bilingual;
    /** Null when they are not on the list of this child. */
    readonly person: string | null;
    /** An ISO time, shown on the clock of the branch. */
    readonly at: string;
    readonly timezone: string;
    /** The child stayed. False: found later, and the child may have left. */
    readonly blocked: boolean;
    /** For the manager and not for a guardian. */
    readonly isStaff: boolean;
  };
  /** Without what happened: an email is read over shoulders. */
  readonly 'serious-incident': {
    readonly name: string;
    readonly nursery: Bilingual;
    readonly child: Bilingual;
    /** An ISO time, shown on the clock of the branch. */
    readonly at: string;
    readonly timezone: string;
    /** For the manager, who has to approve it, and not for a guardian. */
    readonly isStaff: boolean;
  };
  /** To the owners. The reason is in the words of the platform's staff. */
  readonly 'nursery-suspended': NurseryClosed & {
    /** An ISO time, or null when guardians cannot read either. */
    readonly parentsReadUntil: string | null;
  };
  readonly 'nursery-reactivated': { readonly name: string; readonly nursery: Bilingual };
  readonly 'nursery-deletion-requested': NurseryClosed & {
    /** An ISO time. */
    readonly purgeAfter: string;
  };
  /** To the owners, at once (BR-17). */
  readonly 'nursery-opened-to-staff': {
    readonly name: string;
    readonly nursery: Bilingual;
    /** In the words of the platform's staff. */
    readonly reason: string;
    /** When it ends: an ISO time, shown on the clock of the nursery. */
    readonly at: string;
    readonly timezone: string;
  };
  /** To whoever is on call for the platform (SEC-PLAT-003). It names no person and no text. */
  readonly 'audit-chain-broken': {
    /** The id of the nursery, or `platform`. */
    readonly chain: string;
    readonly position: string;
    readonly problem: string;
  };
  /** Anything but SAFETY and SECURITY, whose emails say more. It names no child. */
  readonly notification: {
    readonly name: string;
    readonly nursery: Bilingual;
    readonly about: Exclude<NotificationCategory, 'SAFETY' | 'SECURITY'>;
    readonly link: string;
  };
}
interface NurseryClosed {
  readonly name: string;
  readonly nursery: Bilingual;
  readonly reason: string;
  readonly timezone: string;
}
export type MailTemplate = keyof MailParams;

export interface Bilingual {
  readonly ar: string;
  readonly en: string;
}

/** One entry per template: which parameters must not outlive the delivery. */
export const SECRET_PARAMS: ReadonlySet<string> = new Set(['link']);

interface Content {
  readonly subject: string;
  readonly paragraphs: readonly string[];
  readonly button?: { readonly label: string; readonly link: string };
}

type Renderer<T extends MailTemplate> = Record<MailLocale, (params: MailParams[T]) => Content>;

const TEMPLATES: { readonly [T in MailTemplate]: Renderer<T> } = {
  invitation: {
    ar: ({ name, nursery, link }) => ({
      subject: `دعوة للانضمام إلى ${nursery?.ar ?? 'KinderFlow'}`,
      paragraphs: [
        `مرحبًا ${name}،`,
        `تمت دعوتك للانضمام إلى ${nursery?.ar ?? 'فريق KinderFlow'}. اختر كلمة مرور لتفعيل حسابك.`,
        'الرابط صالح لمدة 7 أيام ولمرة واحدة. إذا لم تكن تتوقع هذه الدعوة فتجاهل الرسالة.',
      ],
      button: { label: 'تفعيل الحساب', link },
    }),
    en: ({ name, nursery, link }) => ({
      subject: `You are invited to join ${nursery?.en ?? 'KinderFlow'}`,
      paragraphs: [
        `Hello ${name},`,
        `You were invited to join ${nursery?.en ?? 'the KinderFlow team'}. Choose a password to activate your account.`,
        "The link works once, for 7 days. If you didn't expect this invitation, ignore this email.",
      ],
      button: { label: 'Activate the account', link },
    }),
  },
  'password-reset': {
    ar: ({ name, nursery, link }) => ({
      subject: 'تغيير كلمة المرور',
      paragraphs: [
        `مرحبًا ${name}،`,
        nursery
          ? `طلبت تغيير كلمة المرور لحسابك في ${nursery.ar}. الرابط صالح لمدة 15 دقيقة ولمرة واحدة.`
          : 'طلبت تغيير كلمة المرور. الرابط صالح لمدة 15 دقيقة ولمرة واحدة.',
        'إذا لم تطلب ذلك فتجاهل هذه الرسالة، ولن تتغير كلمة المرور.',
      ],
      button: { label: 'اختيار كلمة مرور جديدة', link },
    }),
    en: ({ name, nursery, link }) => ({
      subject: 'Reset your password',
      paragraphs: [
        `Hello ${name},`,
        `You asked to reset the password of your ${nursery ? `${nursery.en} ` : ''}account. The link works once, for 15 minutes.`,
        "If you didn't ask for this, ignore this email and your password stays the same.",
      ],
      button: { label: 'Set a new password', link },
    }),
  },
  'password-changed': {
    ar: ({ name }) => ({
      subject: 'تم تغيير كلمة المرور',
      paragraphs: [
        `مرحبًا ${name}،`,
        'تم تغيير كلمة مرور حسابك، وتم تسجيل الخروج من كل الأجهزة.',
        'إذا لم تفعل ذلك فغيّر كلمة المرور الآن وأبلغ إدارة الحضانة.',
      ],
    }),
    en: ({ name }) => ({
      subject: 'Your password was changed',
      paragraphs: [
        `Hello ${name},`,
        'The password of your account was changed, and every device was signed out.',
        "If this wasn't you, reset your password now and tell your nursery's administrator.",
      ],
    }),
  },
  'account-locked': {
    ar: ({ name, minutes }) => ({
      subject: 'تم إيقاف تسجيل الدخول مؤقتًا',
      paragraphs: [
        `مرحبًا ${name}،`,
        `أُدخلت كلمة مرور خاطئة عدة مرات، فأوقفنا تسجيل الدخول إلى حسابك لمدة ${minutes} ${minutes > 10 ? 'دقيقة' : 'دقائق'}.`,
        'إذا لم تكن أنت من حاول، فغيّر كلمة المرور.',
      ],
    }),
    en: ({ name, minutes }) => ({
      subject: 'Sign-in is paused on your account',
      paragraphs: [
        `Hello ${name},`,
        `A wrong password was entered several times, so sign-in to your account is paused for ${minutes} minutes.`,
        "If it wasn't you, reset your password.",
      ],
    }),
  },
  'second-factor-changed': {
    ar: ({ name, change }) => ({
      subject: change === 'added' ? 'تم ربط تطبيق المصادقة بحسابك' : 'تمت إزالة تطبيق المصادقة',
      paragraphs: [
        `مرحبًا ${name}،`,
        change === 'added'
          ? 'سيُطلب رمز من التطبيق مع كلمة المرور عند كل تسجيل دخول.'
          : 'تم تسجيل الخروج من كل الأجهزة. ستربط تطبيقًا جديدًا عند تسجيل الدخول القادم.',
        'إذا لم تطلب ذلك فغيّر كلمة المرور الآن وأبلغ فريق KinderFlow.',
      ],
    }),
    en: ({ name, change }) => ({
      subject:
        change === 'added'
          ? 'An authenticator app was linked to your account'
          : 'Your authenticator app was removed',
      paragraphs: [
        `Hello ${name},`,
        change === 'added'
          ? 'From now on, every sign-in needs a code from the app as well as your password.'
          : 'Every device was signed out. You will link a new app the next time you sign in.',
        "If you didn't ask for this, reset your password now and tell the platform team.",
      ],
    }),
  },
  'pickup-list-changed': {
    ar: ({ name, nursery, child, person, change, waiting }) => ({
      subject: 'تغيّرت قائمة المصرح لهم بالاستلام',
      paragraphs: [
        `مرحبًا ${name}،`,
        {
          added: `أُضيف ${person} إلى قائمة المصرح لهم باستلام ${child.ar}.`,
          changed: `تغيّرت بيانات ${person} في قائمة المصرح لهم باستلام ${child.ar}.`,
          approved: `وافقت الحضانة على ${person} ضمن المصرح لهم باستلام ${child.ar}.`,
          removed: `حُذف ${person} من قائمة المصرح لهم باستلام ${child.ar}.`,
        }[change],
        ...(waiting ? ['لا يُسمح لهذا الشخص باستلام الطفل قبل موافقة الحضانة.'] : []),
        `إذا لم تكن تتوقع هذا التغيير فاتصل بإدارة ${nursery.ar} فورًا.`,
      ],
    }),
    en: ({ name, nursery, child, person, change, waiting }) => ({
      subject: 'The pickup list changed',
      paragraphs: [
        `Hello ${name},`,
        {
          added: `${person} was added to the people who may collect ${child.en}.`,
          changed: `The details of ${person}, who is on the pickup list of ${child.en}, changed.`,
          approved: `The nursery approved ${person} to collect ${child.en}.`,
          removed: `${person} was removed from the people who may collect ${child.en}.`,
        }[change],
        ...(waiting ? ['They cannot collect the child until the nursery approves.'] : []),
        `If you did not expect this change, call ${nursery.en} right away.`,
      ],
    }),
  },
  'pickup-refused': {
    ar: ({ name, nursery, child, person, blocked, isStaff, ...when }) => ({
      subject: `تنبيه سلامة: محاولة استلام ${child.ar} دون تصريح`,
      paragraphs: [
        `مرحبًا ${name}،`,
        `حاول ${person ?? 'شخص غير مدرج في قائمة المصرح لهم'} استلام ${child.ar} يوم ${timeOf('ar-EG-u-nu-latn', when)} دون تصريح سارٍ.`,
        blocked
          ? `رفضت البوابة تسليم الطفل، ولم يخرج من الحضانة.`
          : `سُجّلت المحاولة والجهاز غير متصل بالإنترنت، ولا يمكننا تأكيد وجود الطفل في الحضانة.`,
        isStaff
          ? blocked
            ? 'راجع المحاولة وتواصل مع ولي الأمر.'
            : 'تأكد من مكان الطفل فورًا، ثم اتخذ قرارًا في قائمة المراجعة.'
          : `اتصل بإدارة ${nursery.ar} فورًا إذا لم تكن على علم بهذا.`,
      ],
    }),
    en: ({ name, nursery, child, person, blocked, isStaff, ...when }) => ({
      subject: `Safety alert: someone tried to collect ${child.en} without permission`,
      paragraphs: [
        `Hello ${name},`,
        `${person ?? 'Someone who is not on the pickup list'} tried to collect ${child.en} on ${timeOf('en-GB', when)} without a valid permission.`,
        blocked
          ? `The gate refused, and ${child.en} stayed at the nursery.`
          : `The device was offline at the time, and we cannot confirm that ${child.en} stayed at the nursery.`,
        isStaff
          ? blocked
            ? 'Look into it and contact the guardian.'
            : 'Find out right away where the child is. Then decide on the event in the review queue.'
          : `If you did not know about this, call ${nursery.en} right away.`,
      ],
    }),
  },
  'serious-incident': {
    ar: ({ name, nursery, child, isStaff, ...when }) => ({
      subject: `تنبيه سلامة: بلاغ حادث يخص ${child.ar}`,
      paragraphs: [
        `مرحبًا ${name}،`,
        `سجّلت ${nursery.ar} بلاغًا عن حادث يخص ${child.ar}، بتاريخ ${timeOf('ar-EG-u-nu-latn', when)}.`,
        isStaff
          ? 'افتح قائمة المراجعة في KinderFlow لاعتماد البلاغ وتسجيل الاتصال بولي الأمر.'
          : `افتح KinderFlow لقراءة التفاصيل وتأكيد الاطلاع، أو اتصل بإدارة ${nursery.ar}.`,
      ],
    }),
    en: ({ name, nursery, child, isStaff, ...when }) => ({
      subject: `Safety alert: an incident with ${child.en}`,
      paragraphs: [
        `Hello ${name},`,
        `${nursery.en} recorded an incident with ${child.en} on ${timeOf('en-GB', when)}.`,
        isStaff
          ? 'Open the review queue in KinderFlow to approve the report and to record the call to the family.'
          : `Open KinderFlow to read what happened and to confirm that you did, or call ${nursery.en}.`,
      ],
    }),
  },
  'nursery-suspended': {
    ar: ({ name, nursery, reason, parentsReadUntil, timezone }) => ({
      subject: `تم إيقاف حساب ${nursery.ar} مؤقتًا`,
      paragraphs: [
        `مرحبًا ${name}،`,
        `أوقفنا حساب ${nursery.ar} على KinderFlow مؤقتًا، وتم تسجيل خروج الجميع. بيانات الحضانة محفوظة كما هي.`,
        `السبب: ${reason}`,
        parentsReadUntil === null
          ? 'لا يمكن لأحد تسجيل الدخول حتى إعادة التفعيل.'
          : `يمكن لأولياء الأمور تسجيل الدخول للقراءة فقط حتى ${dateOf('ar-EG-u-nu-latn', parentsReadUntil, timezone)}.`,
        'للاستفسار تواصل مع فريق KinderFlow.',
      ],
    }),
    en: ({ name, nursery, reason, parentsReadUntil, timezone }) => ({
      subject: `The account of ${nursery.en} is suspended`,
      paragraphs: [
        `Hello ${name},`,
        `We suspended the KinderFlow account of ${nursery.en}, and everyone was signed out. All data of the nursery is kept.`,
        `Reason: ${reason}`,
        parentsReadUntil === null
          ? 'Nobody can sign in until the account is active again.'
          : `Guardians can sign in and read until ${dateOf('en-GB', parentsReadUntil, timezone)}.`,
        'If you have questions, contact the KinderFlow team.',
      ],
    }),
  },
  'nursery-reactivated': {
    ar: ({ name, nursery }) => ({
      subject: `عاد حساب ${nursery.ar} للعمل`,
      paragraphs: [
        `مرحبًا ${name}،`,
        `أعدنا تفعيل حساب ${nursery.ar} على KinderFlow. يمكن للجميع تسجيل الدخول من جديد.`,
      ],
    }),
    en: ({ name, nursery }) => ({
      subject: `The account of ${nursery.en} is active again`,
      paragraphs: [
        `Hello ${name},`,
        `The KinderFlow account of ${nursery.en} is active again. Everyone can sign in.`,
      ],
    }),
  },
  'nursery-deletion-requested': {
    ar: ({ name, nursery, reason, purgeAfter, timezone }) => ({
      subject: `سُجّل طلب حذف حساب ${nursery.ar}`,
      paragraphs: [
        `مرحبًا ${name}،`,
        `سجّلنا طلب حذف حساب ${nursery.ar} على KinderFlow وأغلقنا الحساب. لم نحذف أي بيانات.`,
        `السبب: ${reason}`,
        `يمكن التراجع عن الطلب حتى ${dateOf('ar-EG-u-nu-latn', purgeAfter, timezone)}. إذا لم تطلب ذلك فتواصل مع فريق KinderFlow فورًا.`,
      ],
    }),
    en: ({ name, nursery, reason, purgeAfter, timezone }) => ({
      subject: `Deletion of the account of ${nursery.en} was requested`,
      paragraphs: [
        `Hello ${name},`,
        `We recorded a request to delete the KinderFlow account of ${nursery.en}, and closed the account. Nothing was deleted.`,
        `Reason: ${reason}`,
        `The request can be taken back until ${dateOf('en-GB', purgeAfter, timezone)}. If you did not ask for this, contact the KinderFlow team right away.`,
      ],
    }),
  },
  'nursery-opened-to-staff': {
    ar: ({ name, nursery, reason, ...when }) => ({
      subject: `فريق KinderFlow فتح بيانات ${nursery.ar} للقراءة`,
      paragraphs: [
        `مرحبًا ${name}،`,
        `فتح أحد أفراد فريق الدعم في KinderFlow بيانات ${nursery.ar} للقراءة فقط، حتى ${timeOf('ar-EG-u-nu-latn', when)} بحد أقصى.`,
        `السبب: ${reason}`,
        'كل ما يطّلع عليه يُسجَّل في سجل التدقيق الخاص بالحضانة، ولا يمكنه تغيير أي شيء.',
        'إذا لم تكن على علم بهذا فتواصل مع فريق KinderFlow.',
      ],
    }),
    en: ({ name, nursery, reason, ...when }) => ({
      subject: `KinderFlow staff opened the data of ${nursery.en} to read it`,
      paragraphs: [
        `Hello ${name},`,
        `A member of the KinderFlow support team opened the data of ${nursery.en}, to read only, until ${timeOf('en-GB', when)} at the latest.`,
        `Reason: ${reason}`,
        'Everything they look at is recorded in the audit log of the nursery, and they cannot change anything.',
        'If you did not know about this, contact the KinderFlow team.',
      ],
    }),
  },
  'audit-chain-broken': {
    ar: ({ chain, position, problem }) => ({
      subject: 'عاجل: سجل التدقيق لم يعد سليمًا',
      paragraphs: [
        `فشل التحقق الليلي من سجل التدقيق (SEC-PLAT-003).`,
        `السلسلة: ${chain}`,
        `الموضع: ${position}`,
        `المشكلة: ${problem}`,
        'لا تغيّر شيئًا في قاعدة البيانات. جمّد الوضع وابدأ التحقيق.',
      ],
    }),
    en: ({ chain, position, problem }) => ({
      subject: 'Urgent: the audit log is not intact',
      paragraphs: [
        'The nightly check of the audit log failed (SEC-PLAT-003).',
        `Chain: ${chain}`,
        `Position: ${position}`,
        `Problem: ${problem}`,
        'Change nothing in the database. Freeze it and start the investigation.',
      ],
    }),
  },
  notification: {
    ar: ({ name, nursery, about, link }) => ({
      subject: {
        ATTENDANCE: 'إشعار عن الحضور والانصراف',
        REPORTS: 'إشعار عن التقارير اليومية',
        INCIDENTS: 'إشعار عن بلاغ حادث',
        MESSAGES: 'رسالة جديدة',
        ANNOUNCEMENTS: 'إعلان جديد من الحضانة',
        BILLING: 'إشعار عن الفواتير والمدفوعات',
      }[about],
      paragraphs: [
        `مرحبًا ${name}،`,
        `لديك إشعار جديد من ${nursery.ar}. افتح KinderFlow لقراءته.`,
        'يمكنك اختيار الإشعارات التي تصلك بالبريد من إعدادات الإشعارات في التطبيق.',
      ],
      button: { label: 'فتح الإشعارات', link },
    }),
    en: ({ name, nursery, about, link }) => ({
      subject: {
        ATTENDANCE: 'A notification about attendance',
        REPORTS: 'A notification about daily reports',
        INCIDENTS: 'A notification about an incident',
        MESSAGES: 'A new message',
        ANNOUNCEMENTS: 'A new announcement from the nursery',
        BILLING: 'A notification about invoices and payments',
      }[about],
      paragraphs: [
        `Hello ${name},`,
        `You have a new notification from ${nursery.en}. Open KinderFlow to read it.`,
        'You can choose which notifications reach you by email in the notification settings of the app.',
      ],
      button: { label: 'Open notifications', link },
    }),
  },
};

function timeOf(locale: string, { at, timezone }: { at: string; timezone: string }): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: timezone,
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(new Date(at));
}

const dateOf = (locale: string, at: string, timeZone: string): string =>
  new Intl.DateTimeFormat(locale, { timeZone, dateStyle: 'long' }).format(new Date(at));

const escape = (text: string): string =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

export interface RenderedMail {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

export function renderMail<T extends MailTemplate>(
  template: T,
  locale: MailLocale,
  params: MailParams[T],
): RenderedMail {
  const { subject, paragraphs, button } = TEMPLATES[template][locale](params);
  const text = [...paragraphs, ...(button ? [`${button.label}: ${button.link}`] : [])].join('\n\n');
  const body = [
    ...paragraphs.map((p) => `<p>${escape(p)}</p>`),
    ...(button
      ? [
          `<p><a href="${escape(button.link)}" style="display:inline-block;padding:12px 20px;` +
            `border-radius:8px;background:#1f5f8b;color:#ffffff;text-decoration:none">` +
            `${escape(button.label)}</a></p>`,
        ]
      : []),
  ].join('\n');
  const html =
    `<!doctype html>\n<html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}">\n` +
    `<body style="font-family:Tahoma,Arial,sans-serif;font-size:16px;line-height:1.7">\n${body}\n</body>\n</html>\n`;
  return { subject, text, html };
}
