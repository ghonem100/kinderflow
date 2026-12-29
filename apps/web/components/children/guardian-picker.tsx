'use client';

import { Button, Input } from '@kf/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, type Ref } from 'react';
import { ApiErrorCard } from '@/components/api-error-card';
import { useViewer } from '@/components/roles';
import { useApi } from '@/lib/api/provider';
import { queryKey } from '@/lib/api/query';
import { useSearch } from '@/lib/use-search';
import { GuardianFields } from './guardians';
import { Avatar } from './media';

/** A guardian who is registered already, such as the mother of a sister or brother. */
export interface PickedGuardian {
  readonly id: string;
  readonly name: string;
}

const RESULTS = 5;

interface GuardianPickerProps {
  /** Where the link sits in the body, such as `/guardians/0`. */
  readonly at: string;
  readonly picked: PickedGuardian | null;
  readonly onPick: (guardian: PickedGuardian | null) => void;
  /** Guardians that the child has already. */
  readonly taken: readonly string[];
  readonly messageFor: (name: string) => string | undefined;
}

/** Someone registered before, found by name or phone, or the details of a new guardian. */
export function GuardianPicker({ at, picked, onPick, taken, messageFor }: GuardianPickerProps) {
  const t = useTranslations('guardians');
  const chosen = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const last = useRef(picked);
  const problem = messageFor(`${at}/guardian_id`);

  // The button that was pressed is gone, so the focus goes to what replaced it.
  useEffect(() => {
    if (last.current?.id === picked?.id) return;
    last.current = picked;
    (picked ? chosen : search).current?.focus();
  }, [picked]);

  if (!picked) {
    return (
      <>
        <GuardianSearch
          inputRef={search}
          helper={t('findHelp')}
          none={t('notFound')}
          taken={taken}
          onPick={onPick}
        />
        <GuardianFields at={`${at}/profile`} messageFor={messageFor} />
      </>
    );
  }
  return (
    <div
      ref={chosen}
      role="group"
      aria-label={t('registered', { name: picked.name })}
      data-pointer={`${at}/guardian_id`}
      tabIndex={-1}
      className="focus-ring flex flex-wrap items-center gap-3 rounded-md bg-primary-100 p-3"
    >
      <input type="hidden" name={`${at}/guardian_id`} value={picked.id} />
      <Avatar name={picked.name} />
      <span className="flex-1">{t('registered', { name: picked.name })}</span>
      <Button variant="ghost" onClick={() => onPick(null)}>
        {t('someoneElse')}
      </Button>
      {problem ? <p className="w-full font-medium text-danger-600">{problem}</p> : null}
    </div>
  );
}

interface SearchProps {
  readonly inputRef?: Ref<HTMLInputElement>;
  readonly helper: string;
  /** What to say when nobody was found. */
  readonly none: string;
  readonly taken?: readonly string[];
  readonly onPick: (guardian: PickedGuardian) => void;
}

export function GuardianSearch({ inputRef, helper, none, taken = [], onPick }: SearchProps) {
  const t = useTranslations();
  const locale = useLocale();
  const api = useApi();
  const { surface } = useViewer();
  const { typed, setTyped, search, tooShort } = useSearch();
  const { data, error, refetch } = useQuery({
    queryKey: queryKey(surface, 'guardians', { search }),
    queryFn: ({ signal }) =>
      api.request('get', '/guardians', { signal, query: { q: search, limit: RESULTS } }),
    enabled: search !== '',
    placeholderData: keepPreviousData,
  });
  const found = search ? data?.data.filter(({ guardian }) => !taken.includes(guardian.id)) : [];
  return (
    <div className="flex flex-col gap-2">
      <Input
        ref={inputRef}
        type="search"
        label={t('guardians.find')}
        helper={tooShort ? t('children.searchHelp') : helper}
        dir="auto"
        maxLength={100}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        // Enter would send the form around it.
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault();
        }}
      />
      {error ? <ApiErrorCard error={error} onRetry={() => void refetch()} /> : null}
      <p role="status" className="text-body-sm text-secondary empty:hidden">
        {search && found?.length === 0 ? none : null}
      </p>
      {found && found.length > 0 ? (
        <ul aria-label={t('guardians.results')} className="flex flex-col gap-2">
          {found.map(({ guardian: { id, full_name, phone }, children }) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => onPick({ id, name: full_name })}
                className="focus-ring flex min-h-touch w-full flex-col items-start rounded-md border border-default px-3 py-2 text-start hover:border-primary-600"
              >
                <span className="font-medium">
                  <bdi>{full_name}</bdi> · <bdi dir="ltr">{phone}</bdi>
                </span>
                {children.length > 0 ? (
                  <span className="text-body-sm text-secondary">
                    {t('guardians.childrenOf', {
                      names: new Intl.ListFormat(locale).format(
                        children.map(({ name }) => name[locale]),
                      ),
                    })}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
