/**
 * Which role sees which surface, and which navigation inside it.
 *
 * Source: Design System §06 (role-based IA) and §4.1 (shells). This is the
 * single table behind both the navigation and the route check, so a link that
 * is not rendered is also a URL that answers 404.
 *
 * It is a rendering rule, not a security boundary: the API authorizes every
 * request on its own (RBAC §2.2).
 */

/** RBAC §2.1 role codes that can sign in. SYSTEM is a job identity. */
export const ROLES = [
  'SUPER_ADMIN',
  'OWNER',
  'BRANCH_MANAGER',
  'ACCOUNTANT',
  'RECEPTIONIST',
  'TEACHER',
  'PARENT',
] as const;
export type Role = (typeof ROLES)[number];

export const SURFACES = ['console', 'teacher', 'parent', 'gate', 'platform'] as const;
export type Surface = (typeof SURFACES)[number];

/** Section ids. `''` is a surface's own home. Labels live in `@kf/i18n`. */
export type SectionId =
  | 'dashboard'
  | 'branches'
  | 'classrooms'
  | 'children'
  | 'attendance'
  | 'incidents'
  | 'staff'
  | 'billing'
  | 'invoices'
  | 'payments'
  | 'fee-plans'
  | 'aging'
  | 'exports'
  | 'analytics'
  | 'messages'
  | 'approvals'
  | 'admissions'
  | 'settings'
  | 'audit'
  | 'subscription'
  | 'today'
  | 'log'
  | 'reports'
  | 'inbox'
  | 'feed'
  | 'more'
  | 'gate'
  | 'tenants'
  | 'health'
  | 'flags'
  | 'break-glass';

export interface SurfaceAccess {
  readonly surface: Surface;
  /** Ordered navigation. The first entry is the surface's home. */
  readonly primary: readonly SectionId[];
  readonly secondary: readonly SectionId[];
}

const access = (
  surface: Surface,
  primary: readonly SectionId[],
  secondary: readonly SectionId[] = [],
): SurfaceAccess => ({ surface, primary, secondary });

/** Design §06, row by row. The first surface is where the role lands. */
export const ROLE_ACCESS: Readonly<Record<Role, readonly SurfaceAccess[]>> = {
  OWNER: [
    access(
      'console',
      ['dashboard', 'branches', 'children', 'staff', 'billing', 'analytics', 'messages'],
      ['settings', 'audit', 'subscription', 'exports'],
    ),
  ],
  BRANCH_MANAGER: [
    access(
      'console',
      ['dashboard', 'classrooms', 'children', 'attendance', 'incidents', 'staff', 'messages'],
      ['approvals'],
    ),
  ],
  ACCOUNTANT: [
    access('console', ['billing', 'invoices', 'payments', 'fee-plans', 'aging', 'exports']),
  ],
  RECEPTIONIST: [
    access('gate', ['gate']),
    access('console', ['children', 'admissions', 'messages']),
  ],
  TEACHER: [access('teacher', ['today', 'children', 'log', 'reports', 'inbox'])],
  PARENT: [access('parent', ['feed', 'reports', 'messages', 'payments', 'more'])],
  SUPER_ADMIN: [access('platform', ['tenants', 'health', 'flags', 'break-glass', 'exports'])],
};

export const isRole = (value: string | undefined): value is Role =>
  (ROLES as readonly string[]).includes(value ?? '');

const isSurface = (value: string | undefined): value is Surface =>
  (SURFACES as readonly string[]).includes(value ?? '');

export const accessFor = (role: Role | null, surface: Surface): SurfaceAccess | null =>
  (role && ROLE_ACCESS[role].find((entry) => entry.surface === surface)) ?? null;

/** The home section has no segment of its own: `/teacher`, not `/teacher/today`. */
export function hrefFor(entry: SurfaceAccess, section: SectionId): string {
  return section === entry.primary[0] ? `/${entry.surface}` : `/${entry.surface}/${section}`;
}

/** Every page of the surface that has a navigation entry. */
export const pagesOf = (entry: SurfaceAccess): string[] =>
  [...entry.primary, ...entry.secondary].map((section) => hrefFor(entry, section));

export function homeFor(role: Role): string {
  return `/${ROLE_ACCESS[role][0]?.surface ?? ''}`;
}

/** The section a path addresses, or null when this role has no such page. */
export function resolveSection(
  entry: SurfaceAccess,
  segments: readonly string[],
): SectionId | null {
  const [home] = entry.primary;
  if (segments.length === 0) return home ?? null;
  if (segments.length > 1) return null;
  const match = [...entry.primary, ...entry.secondary].find((id) => id === segments[0]);
  return match && match !== home ? match : null;
}

/**
 * `true` — render it. `false` — answer 404, exactly as for a URL that does not
 * exist. `null` — not a surface path, so this check has no opinion.
 */
export function canOpen(role: Role | null, pathname: string): boolean | null {
  const [surface, ...segments] = pathname.split('/').filter(Boolean);
  if (!isSurface(surface)) return null;
  const entry = accessFor(role, surface);
  return entry !== null && resolveSection(entry, segments) !== null;
}
