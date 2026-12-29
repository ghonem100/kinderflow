/**
 * Module-boundary gate — KF-S0-CI-002 (TR-02).
 *
 * Sources: SAD §3.2 (boundary rules), Blueprint §1 folder rules and §3
 * (module layout, public surface = `index.ts`), Sprint 0 Guide §3.1.
 *
 * Paths are matched relative to the directory depcruise runs in. The root
 * script runs it from the repository root; the fixture suite runs it from each
 * fixture directory, which mirrors the repository layout. So every rule is
 * anchored on `^apps/` or `^packages/` and works the same in both places.
 *
 * Unresolvable bare imports (a fixture does not install `@nestjs/common`) keep
 * their module name as the path, and installed ones resolve under
 * `node_modules/`. The framework patterns match both shapes.
 */

/** Framework and ORM code the domain layer must never import (SAD §3.2 rule 6). */
const FRAMEWORK = ['(^|/)@nestjs/', '(^|/)@prisma/', '(^|/)\\.prisma/', '(^|/)prisma/', '^prisma$'];

/** @type {import('dependency-cruiser').IConfiguration} */
export default {
  forbidden: [
    {
      name: 'no-cross-module-deep-import',
      comment:
        'A module may reach another module only through its public index.ts (SAD §3.2 rule 1, Blueprint §3). ' +
        'Import from "modules/<name>/index.ts", or publish what you need from that index.',
      severity: 'error',
      from: { path: '^apps/api/src/modules/([^/]+)/' },
      to: {
        path: '^apps/api/src/modules/([^/]+)/.+',
        pathNot: [
          '^apps/api/src/modules/$1/',
          '^apps/api/src/modules/[^/]+/index\\.(ts|js|mts|mjs)$',
        ],
      },
    },
    {
      name: 'no-framework-in-domain',
      comment:
        'domain/ holds entities and rules only and may not import NestJS or Prisma (SAD §3.2 rules 5-6, Blueprint §3). ' +
        'Put the adapter in infrastructure/ behind an application port.',
      severity: 'error',
      from: { path: ['^apps/api/src/domain/', '^apps/api/src/.+/domain/'] },
      to: { path: FRAMEWORK },
    },
    {
      name: 'no-packages-to-apps',
      comment: 'packages/* never import from apps/* (Blueprint §1 folder rules).',
      severity: 'error',
      from: { path: '^packages/' },
      to: { path: ['^apps/', '(^|/)@kf/(api|web)(/|$)'] },
    },
    {
      name: 'no-dependencies-in-shared',
      comment:
        '@kf/shared is isomorphic pure utilities with zero dependencies and no framework code (Blueprint §1). ' +
        'What it ships may import only its own files. Its tests may use a test runner.',
      severity: 'error',
      from: { path: '^packages/shared/', pathNot: '^packages/shared/test/' },
      to: { pathNot: '^packages/shared/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: {
      path: [
        '(^|/)node_modules/',
        '(^|/)dist/',
        '(^|/)\\.next/',
        '(^|/)__fixtures__/',
        '\\.d\\.ts$',
      ],
    },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      extensions: ['.ts', '.tsx', '.mts', '.js', '.mjs', '.cjs', '.json'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
    },
  },
};
