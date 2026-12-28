import type { ReactNode } from 'react';
import { AppShell } from '@/components/app-shell';
import { requireSurface } from '@/lib/require-access';

export default async function ParentLayout({ children }: { children: ReactNode }) {
  return <AppShell access={await requireSurface('parent')}>{children}</AppShell>;
}
