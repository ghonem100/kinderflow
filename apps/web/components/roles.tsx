'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { may } from '@/lib/permissions';
import { rolesOn, type Role, type Surface } from '@/lib/surfaces';

interface Viewer {
  readonly surface: Surface;
  readonly roles: readonly Role[];
}

const ViewerContext = createContext<Viewer | null>(null);

/** Who is looking, for the parts of a page that depend on the role. */
export const ViewerProvider = ({ surface, roles, children }: Viewer & { children: ReactNode }) => (
  <ViewerContext value={{ surface, roles: rolesOn(roles, surface) }}>{children}</ViewerContext>
);

export function useViewer() {
  const viewer = useContext(ViewerContext);
  if (!viewer) throw new Error('useViewer must be used inside ViewerProvider');
  return {
    ...viewer,
    can: (code: Parameters<typeof may>[1]) => may(viewer.roles, code),
    is: (role: Role) => viewer.roles.includes(role),
  };
}
