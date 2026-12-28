/** Where a role applies (RBAC §2.3). Carried by the `scp` claim. */
export type ScopeLevel = 'tenant' | 'branch' | 'classroom' | 'own-children' | 'platform';

export interface ScopeBinding {
  readonly level: ScopeLevel;
  /** The branch or classroom; absent for the levels that name nothing. */
  readonly id?: string | undefined;
}
