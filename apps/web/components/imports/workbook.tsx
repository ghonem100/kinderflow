'use client';

import { MAX_WORKBOOK_BYTES, type components } from '@kf/contracts';
import { formatNumber, type MESSAGES } from '@kf/i18n';
import { Badge, Button } from '@kf/ui';
import { CircleX, FileSpreadsheet, TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type ChangeEvent } from 'react';
import { PickButton } from '@/components/children/media';
import { DataTable } from '@/components/data-table';
import { Failure } from '@/components/forms/parts';
import { ApiError } from '@/lib/api/error';

type Schemas = components['schemas'];
type Problem = Schemas['ImportProblem'];
type ColumnId = keyof (typeof MESSAGES)['en']['imports']['columns'];

const XLSX = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Shown at first. */
const SOME = 50;

/** A workbook that somebody chose. It stays in the memory of this page. */
export interface Workbook {
  readonly name: string;
  readonly file: string;
}

/** The two templates. They are the same but for their language. */
export function Templates() {
  const t = useTranslations('imports');
  return (
    <ul className="flex flex-wrap gap-x-6 gap-y-2">
      {(['ar', 'en'] as const).map((locale) => (
        <li key={locale}>
          <a
            href={`/templates/kinderflow-import-${locale}.xlsx`}
            download
            className="focus-ring inline-flex min-h-touch items-center gap-2 rounded-sm font-medium text-primary-700 underline"
          >
            <FileSpreadsheet aria-hidden className="size-5" />
            {t(`templates.${locale}`)}
          </a>
        </li>
      ))}
    </ul>
  );
}

const base64Of = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error ?? new Error('unreadable'));
    reader.readAsDataURL(file);
  });

export function WorkbookButton({
  label,
  pending,
  onChoose,
}: {
  label: string;
  pending: boolean;
  onChoose: (workbook: Workbook) => void;
}) {
  const t = useTranslations('imports');
  const [refused, setRefused] = useState<'notAWorkbook' | 'fileTooLarge' | null>(null);
  const choose = async ({ target }: ChangeEvent<HTMLInputElement>) => {
    const file = target.files?.[0];
    // The same file can be chosen again after it was corrected.
    target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.xlsx')) return setRefused('notAWorkbook');
    if (file.size > MAX_WORKBOOK_BYTES) return setRefused('fileTooLarge');
    const content = await base64Of(file).catch(() => '');
    if (content === '') return setRefused('notAWorkbook');
    setRefused(null);
    onChoose({ name: file.name, file: content });
  };
  return (
    <div>
      <PickButton
        label={label}
        describedAs={label}
        accept={[XLSX]}
        icon={FileSpreadsheet}
        pending={pending}
        onChange={(event) => void choose(event)}
      />
      {refused ? (
        <p role="alert" className="mt-2 text-body-sm text-danger-600">
          {t(refused)}
        </p>
      ) : null}
    </div>
  );
}

export function WorkbookFailure({ error }: { error: Error | null }) {
  const t = useTranslations('imports');
  const code = error instanceof ApiError ? error.problem?.errors?.[0]?.code : undefined;
  return (
    <Failure
      error={error}
      message={code === 'notAWorkbook' || code === 'fileTooLarge' ? t(code) : undefined}
    />
  );
}

/** Every mistake with its place in the file, errors first. */
export function Problems({ problems, total }: { problems: readonly Problem[]; total: number }) {
  const t = useTranslations('imports');
  const locale = useLocale();
  const [all, setAll] = useState(false);
  if (problems.length === 0) return null;
  const column = (id: string | null) =>
    id === null ? '—' : t.has(`columns.${id as ColumnId}`) ? t(`columns.${id as ColumnId}`) : id;
  const shown = all ? problems : problems.slice(0, SOME);
  return (
    <section aria-labelledby="problems" className="flex flex-col gap-3">
      <h2 id="problems" className="text-h2 font-semibold">
        {t('problemsTitle', { count: total })}
      </h2>
      <DataTable
        caption={t('problemsTitle', { count: total })}
        rows={shown.map((problem, index) => ({ ...problem, index }))}
        rowKey={({ index }) => String(index)}
        columns={[
          {
            id: 'row',
            label: t('row'),
            cell: ({ sheet, row }) =>
              [
                sheet ? t(`sheets.${sheet}`) : null,
                row === null ? null : t('rowNumber', { row: formatNumber(row, locale) }),
              ]
                .filter(Boolean)
                .join(' · ') || '—',
          },
          { id: 'column', label: t('column'), cell: (it) => column(it.column) },
          { id: 'what', label: t('what'), cell: ({ code }) => t(`problems.${code}`) },
          {
            id: 'level',
            label: t('level'),
            cell: ({ level }) => (
              <Badge
                tone={level === 'error' ? 'danger' : 'warning'}
                icon={level === 'error' ? CircleX : TriangleAlert}
              >
                {t(`levels.${level}`)}
              </Badge>
            ),
          },
        ]}
      />
      {shown.length < problems.length ? (
        <Button variant="secondary" className="self-start" onClick={() => setAll(true)}>
          {t('showAll', { count: problems.length })}
        </Button>
      ) : total > problems.length ? (
        <p className="text-secondary">{t('onlyFirst', { count: problems.length })}</p>
      ) : null}
    </section>
  );
}
