import type { ReactNode } from 'react';
import { ConsoleShell } from '@/components/console-shell';
import { requireSurface } from '@/lib/require-access';

export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  return <ConsoleShell access={await requireSurface('console')}>{children}</ConsoleShell>;
}
