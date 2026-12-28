'use client';

import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FocusEvent, type FormEvent } from 'react';
import {
  bodyOf,
  changesIn,
  controlsOf,
  problemsFrom,
  problemsIn,
  type Problems,
  type Schema,
} from './forms';

interface FormOptions<B, R> {
  readonly schema: Schema;
  readonly send: (body: B) => Promise<R>;
  /** Without a result, nothing had changed and nothing was sent. */
  readonly onDone: (result?: R) => void;
  /** Sends only what differs from the opened form, so that it cannot undo someone else's edit. */
  readonly changesOnly?: boolean;
  /** Turns the controls' values into the body when the two have different shapes. */
  readonly shape?: (values: Record<string, unknown>) => Record<string, unknown>;
}

const same = (values: Record<string, unknown>) => values;

/** One form that sends one request. Its controls are named as `lib/forms.ts` describes. */
export function useForm<B, R>({
  schema,
  send,
  onDone,
  changesOnly,
  shape = same,
}: FormOptions<B, R>) {
  const t = useTranslations();
  const ref = useRef<HTMLFormElement>(null);
  const pressed = useRef(false);
  const opened = useRef<Record<string, unknown>>({});
  const [problems, setProblems] = useState<Problems>({});
  const [failure, setFailure] = useState<Error | null>(null);

  useEffect(() => {
    if (ref.current) opened.current = shape(bodyOf(ref.current));
    // The values the form opened with, whatever is rendered later.
  }, []);

  /** Marks the fields and moves to the first. False when no field on screen is to blame. */
  const mark = (found: Problems): boolean => {
    setProblems(found);
    const first = ref.current && controlsOf(ref.current).find(({ name }) => name in found);
    first?.focus();
    return Boolean(first);
  };

  const check = (name: string) => {
    const form = ref.current;
    const control = form && controlsOf(form).find((candidate) => candidate.name === name);
    if (!control) return;
    const found = control.value ? problemsIn(schema, shape(bodyOf(form)))[name] : undefined;
    setProblems((all) => {
      const others = Object.fromEntries(Object.entries(all).filter(([key]) => key !== name));
      return found ? { ...others, [name]: found } : others;
    });
  };

  const mutation = useMutation({
    mutationFn: send,
    onSuccess: (result) => onDone(result),
    onError: (error) => {
      if (!mark(problemsFrom(error))) setFailure(error);
    },
  });

  return {
    failure,
    pending: mutation.isPending,
    messageFor: (name: string) => {
      const problem = problems[name];
      return problem ? t(problem) : undefined;
    },
    problemAt: (name: string) => problems[name],
    /** For `<form {...form.handlers} noValidate>`. */
    handlers: {
      ref,
      onSubmit: (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (mutation.isPending) return;
        setFailure(null);
        const values = shape(bodyOf(event.currentTarget));
        const body = changesOnly ? changesIn(opened.current, values) : values;
        if (changesOnly && Object.keys(body).length === 0) return onDone();
        const found = problemsIn(schema, body);
        if (Object.keys(found).length > 0) mark(found);
        else mutation.mutate(body as B);
      },
      onPointerDown: () => {
        pressed.current = true;
        const release = () => {
          pressed.current = false;
        };
        window.addEventListener('pointerup', release, { once: true });
        window.addEventListener('pointercancel', release, { once: true });
      },
      /** Checks a field when it is left. One that is still empty is judged on submit. */
      onBlur: (event: FocusEvent<HTMLFormElement>) => {
        const { name } = event.target as unknown as HTMLInputElement;
        if (!name?.startsWith('/')) return;
        // A message that appears while the button is held down moves the button away
        // from under the pointer, and the click is lost.
        if (!pressed.current) return check(name);
        window.addEventListener('pointerup', () => setTimeout(() => check(name)), { once: true });
      },
    },
  };
}
