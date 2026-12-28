/**
 * The transactional emails, in Arabic and English. Plain sentences and one button:
 * the design system's templates arrive with the notification work in Sprint 5.
 */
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
      subject: 'إعادة تعيين كلمة المرور',
      paragraphs: [
        `مرحبًا ${name}،`,
        nursery
          ? `طلبت إعادة تعيين كلمة المرور لحسابك في ${nursery.ar}. الرابط صالح لمدة 15 دقيقة ولمرة واحدة.`
          : 'طلبت إعادة تعيين كلمة المرور. الرابط صالح لمدة 15 دقيقة ولمرة واحدة.',
        'إذا لم تطلب ذلك فتجاهل هذه الرسالة، ولن تتغير كلمة المرور.',
      ],
      button: { label: 'تعيين كلمة مرور جديدة', link },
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
        'إذا لم تفعل ذلك فأعد تعيين كلمة المرور الآن وأبلغ إدارة الحضانة.',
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
        `أُدخلت كلمة مرور خاطئة عدة مرات، فأوقفنا تسجيل الدخول إلى حسابك. المدة بالدقائق: ${minutes}.`,
        'إذا لم تكن أنت من حاول، فأعد تعيين كلمة المرور.',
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
};

const escape = (text: string): string =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

export function renderMail<T extends MailTemplate>(
  template: T,
  locale: MailLocale,
  params: MailParams[T],
): { subject: string; text: string; html: string } {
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
