import type { ReactNode } from 'react';
import { LocaleSwitch } from '@/components/locale-switch';

/** Pages for someone who is not signed in. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-sheet flex-col justify-center gap-6 p-4">
      <header className="flex items-center justify-between">
        <span className="text-h2 font-bold text-primary-600">KinderFlow</span>
        <LocaleSwitch />
      </header>
      <main className="rounded-xl border border-default bg-surface p-6 shadow-1">{children}</main>
    </div>
  );
}
