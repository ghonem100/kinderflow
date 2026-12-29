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
  | 'cycle'
  | 'record-payment'
  | 'credit-notes'
  | 'aging'
  | 'exports'
  | 'analytics'
  | 'messages'
  | 'announcements'
  | 'approvals'
  | 'admissions'
  | 'import'
  | 'settings'
  | 'audit'
  | 'subscription'
  | 'today'
  | 'log'
  | 'reports'
  | 'inbox'
  | 'preferences'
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
  /** Pages that a button leads to. They open like the others and stay out of the navigation. */
  readonly actions: readonly SectionId[];
}

const access = (
  surface: Surface,
  primary: readonly SectionId[],
  secondary: readonly SectionId[] = [],
  actions: readonly SectionId[] = [],
): SurfaceAccess => ({ surface, primary, secondary, actions });

/** Sections whose records have a page of their own, at `/{surface}/{section}/{id}`. */
const RECORD_SECTIONS: readonly SectionId[] = [
  'branches',
  'classrooms',
  'staff',
  'children',
  'reports',
  'incidents',
  'messages',
  'announcements',
  'invoices',
  'payments',
  'tenants',
  // What a grant opens.
  'break-glass',
];
const RECORD_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Design §06, row by row. The first surface is where the role lands. The bell leads to `inbox`. */
export const ROLE_ACCESS: Readonly<Record<Role, readonly SurfaceAccess[]>> = {
  OWNER: [
    access(
      'console',
      ['dashboard', 'branches', 'children', 'staff', 'billing', 'analytics', 'messages'],
      ['incidents', 'announcements', 'settings', 'audit', 'subscription', 'exports'],
      [
        'admissions',
        'import',
        'inbox',
        'preferences',
        // A branch leads to its classrooms.
        'classrooms',
        // The billing page leads to these.
        'invoices',
        'payments',
        'fee-plans',
        'aging',
        'credit-notes',
      ],
    ),
  ],
  BRANCH_MANAGER: [
    access(
      'console',
      ['dashboard', 'classrooms', 'children', 'attendance', 'incidents', 'staff', 'messages'],
      // A manager approves a report when the teacher cannot (KF-S4-RPT-003).
      // RBAC §6: managers and accountants read their part of the audit log.
      ['reports', 'approvals', 'announcements', 'audit'],
      // An invoice or a receipt opens from the fees in a child's record. The figures
      // of the first page lead to `analytics`, which holds no money for a manager.
      ['admissions', 'inbox', 'preferences', 'invoices', 'payments', 'analytics'],
    ),
  ],
  ACCOUNTANT: [
    access(
      'console',
      // Design §06 lists exports as well. RBAC §3 gives them to the owner alone (DISC-049).
      ['billing', 'invoices', 'payments', 'fee-plans', 'aging'],
      ['audit'],
      ['inbox', 'preferences', 'cycle', 'record-payment', 'credit-notes'],
    ),
  ],
  RECEPTIONIST: [
    access('gate', ['gate']),
    access(
      'console',
      ['children', 'admissions', 'messages'],
      // Cash at the door (RBAC §3, Design §07).
      ['incidents', 'announcements', 'payments'],
      ['inbox', 'preferences', 'record-payment'],
    ),
  ],
  TEACHER: [
    // A button on the first page leads to the incidents, and one in the inbox to the messages.
    access(
      'teacher',
      ['today', 'children', 'log', 'reports', 'inbox'],
      [],
      ['incidents', 'messages', 'announcements', 'preferences'],
    ),
  ],
  PARENT: [
    access(
      'parent',
      ['feed', 'reports', 'messages', 'payments', 'more'],
      [],
      ['children', 'inbox', 'preferences', 'incidents', 'announcements', 'invoices'],
    ),
  ],
  SUPER_ADMIN: [access('platform', ['tenants', 'health', 'flags', 'break-glass', 'exports'])],
};

export const isRole = (value: string | undefined): value is Role =>
  (ROLES as readonly string[]).includes(value ?? '');

/** `ROLES` is ordered from the widest reach down, which settles where two roles land. */
const byRank = (roles: readonly Role[]): Role[] => ROLES.filter((role) => roles.includes(role));

const isSurface = (value: string | undefined): value is Surface =>
  (SURFACES as readonly string[]).includes(value ?? '');

/** The roles that bring someone to a surface. A manager's own child is not a manager's work. */
export const rolesOn = (roles: readonly Role[], surface: Surface): Role[] =>
  roles.filter((role) => ROLE_ACCESS[role].some((entry) => entry.surface === surface));

/** What these roles see on a surface. Someone with two roles gets both sets of pages. */
export function accessFor(roles: readonly Role[], surface: Surface): SurfaceAccess | null {
  const entries = byRank(roles).flatMap((role) =>
    ROLE_ACCESS[role].filter((entry) => entry.surface === surface),
  );
  if (entries.length < 2) return entries[0] ?? null;
  const primary = new Set(entries.flatMap((entry) => entry.primary));
  const secondary = new Set(entries.flatMap((entry) => entry.secondary));
  const actions = new Set(entries.flatMap((entry) => entry.actions));
  return access(
    surface,
    [...primary],
    [...secondary].filter((section) => !primary.has(section)),
    [...actions].filter((section) => !primary.has(section) && !secondary.has(section)),
  );
}

/** Every surface these roles may open, the one they land on first. */
export const surfacesOf = (roles: readonly Role[]): Surface[] => [
  ...new Set(byRank(roles).flatMap((role) => ROLE_ACCESS[role].map(({ surface }) => surface))),
];

/** The home section has no segment of its own: `/teacher`, not `/teacher/today`. */
export function hrefFor(entry: SurfaceAccess, section: SectionId): string {
  return section === entry.primary[0] ? `/${entry.surface}` : `/${entry.surface}/${section}`;
}

/** The page of one record. It names its section even where the list is the surface's home. */
export const recordHref = (surface: Surface, section: SectionId, id: string): string =>
  `/${surface}/${section}/${id}`;

/** Every page of the surface that has a navigation entry. */
export const pagesOf = (entry: SurfaceAccess): string[] =>
  [...entry.primary, ...entry.secondary].map((section) => hrefFor(entry, section));

export const homeFor = (roles: readonly Role[]): string => `/${surfacesOf(roles)[0] ?? ''}`;

export interface SurfacePage {
  readonly section: SectionId;
  /** Set on the page of one record. */
  readonly record: string | null;
}

/** The page a path addresses, or null when there is no such page for this person. */
export function resolvePage(entry: SurfaceAccess, segments: readonly string[]): SurfacePage | null {
  const [home] = entry.primary;
  const [first, record, ...rest] = segments;
  if (first === undefined) return home ? { section: home, record: null } : null;
  const section = [...entry.primary, ...entry.secondary, ...entry.actions].find(
    (id) => id === first,
  );
  if (!section || rest.length > 0) return null;
  if (record === undefined) return section === home ? null : { section, record: null };
  return RECORD_SECTIONS.includes(section) && RECORD_ID.test(record) ? { section, record } : null;
}

/** `resolvePage` for a whole path of this surface. */
export const pageAt = (entry: SurfaceAccess, pathname: string): SurfacePage | null =>
  resolvePage(entry, pathname.split('/').filter(Boolean).slice(1));

/**
 * `true` — render it. `false` — answer 404, exactly as for a URL that does not
 * exist. `null` — not a surface path, so this check has no opinion.
 */
export function canOpen(roles: readonly Role[], pathname: string): boolean | null {
  const [surface, ...segments] = pathname.split('/').filter(Boolean);
  if (!isSurface(surface)) return null;
  const entry = accessFor(roles, surface);
  return entry !== null && resolvePage(entry, segments) !== null;
}
