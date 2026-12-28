import type { ReactNode } from 'react';
import { GateShell } from '@/components/gate-shell';
import { requireSurface } from '@/lib/require-access';

export default async function GateLayout({ children }: { children: ReactNode }) {
  await requireSurface('gate');
  return <GateShell>{children}</GateShell>;
}
