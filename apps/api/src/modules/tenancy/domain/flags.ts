/** The flags that the code knows (KF-S7-PLAT-003; Blueprint §11), and what counts. */
import type { FlagKind } from '@kf/contracts';

export interface FlagDefinition {
  readonly kind: FlagKind;
  readonly description: { readonly ar: string; readonly en: string };
  /** While nobody has set it. */
  readonly enabled: boolean;
}

export const FLAGS = {
  ai_drafting: {
    kind: 'kill_switch',
    description: {
      ar: 'كتابة مسودات التقارير اليومية بالذكاء الاصطناعي. عند الإيقاف يكتبها القالب الثابت.',
      en: 'Drafting daily reports with AI. When off, the standard template writes them.',
    },
    enabled: true,
  },
  media_upload: {
    kind: 'kill_switch',
    description: {
      ar: 'رفع الصور والمستندات. عند الإيقاف تبقى الملفات الموجودة متاحة ولا يُقبل ملف جديد.',
      en: 'Uploading photos and documents. When off, existing files stay available and no new file is taken.',
    },
    enabled: true,
  },
} as const satisfies Record<string, FlagDefinition>;
export type FlagKey = keyof typeof FLAGS;

export const flagOf = (key: string): FlagDefinition | null =>
  Object.hasOwn(FLAGS, key) ? FLAGS[key as FlagKey] : null;

export interface FlagRow {
  readonly key: string;
  readonly tenantId: string | null;
  readonly isEnabled: boolean;
}

/** The global rows and those of ONE tenant to what counts for it. */
export function resolveFlags(rows: readonly FlagRow[]): Record<string, boolean> {
  const keys = new Set([...Object.keys(FLAGS), ...rows.map(({ key }) => key)]);
  return Object.fromEntries(
    [...keys].sort().map((key) => {
      const of = (isGlobal: boolean) =>
        rows.find((row) => row.key === key && (row.tenantId === null) === isGlobal)?.isEnabled;
      const flag = flagOf(key);
      const everywhere = of(true) ?? flag?.enabled ?? false;
      const own = of(false) ?? everywhere;
      return [key, flag?.kind === 'kill_switch' ? everywhere && own : own];
    }),
  );
}
