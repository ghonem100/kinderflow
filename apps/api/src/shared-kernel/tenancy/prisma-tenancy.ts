/**
 * Prisma × PostgreSQL RLS integration (KF-S0-RLS-001 / ADR-010).
 *
 * Three layers, in the order they fire:
 *
 *   1. APPLICATION GUARD — a tenant-scoped model used with no ambient context
 *      throws before any SQL leaves the process.
 *   2. FILTER INJECTION — the tenant predicate is added to every operation as
 *      defence in depth, so a policy gap does not immediately become a leak.
 *   3. POSTGRESQL RLS — the authoritative layer. `SET LOCAL app.tenant_id`
 *      inside the interactive transaction; policies decide what the row-level
 *      truth is. Layers 1 and 2 are convenience and early failure, not trust.
 *
 * Which layer is authoritative matters: if 1 and 2 disagree with 3, 3 wins, and
 * that is the design. `kf_api` has no BYPASSRLS, so a mistake in this file
 * cannot widen visibility beyond what the policies allow — it can only produce
 * a confusing error or an over-narrow result.
 *
 * The operation is re-issued on the transaction client held in the context.
 * That is the load-bearing detail: `SET LOCAL` is transaction-scoped, so an
 * operation running on the base client would be outside its effect and would
 * see nothing (RLS fails closed). Routing onto the same transaction is what
 * connects the application call to the session variable that authorises it.
 */
import { TENANT_SCOPED_MODELS, TENANT_FIELD } from './model-manifest.generated.ts';
import { getTenantStore, runWithTenantStore, type TenantStore } from './tenant-context.ts';
import {
  BreakGlassEndedError,
  TenantContextMissingError,
  TenantMismatchError,
} from './tenancy-errors.ts';

/** `SpikeChild` -> `spikeChild`, matching the client's property names. */
const clientKey = (model: string): string => model.charAt(0).toLowerCase() + model.slice(1);

/** Operations that carry a `where` we can narrow. */
const WHERE_OPS = new Set([
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'updateMany',
  'deleteMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'delete',
]);

/**
 * `findUnique` rejects a `where` containing non-unique fields, so injecting the
 * tenant predicate into it is a type error. Rewriting to `findFirst` keeps the
 * predicate and returns the same shape.
 */
const UNIQUE_OPS: Record<string, string> = {
  findUnique: 'findFirst',
  findUniqueOrThrow: 'findFirstOrThrow',
};

/**
 * Prisma operation arguments are structurally dynamic — their shape depends on
 * the model and the operation. `unknown` values with narrow casts at the point
 * of use keep Blueprint §12's no-`any` rule intact while still letting this
 * layer rewrite argument objects it cannot statically describe.
 */
type AnyArgs = Record<string, unknown>;

/** A model delegate on a client, e.g. `tx.spikeChild`. */
type Delegate = Record<string, (args: AnyArgs) => Promise<unknown>>;

/** What Prisma hands the `$allOperations` hook. */
interface TenancyHookArgs {
  model: string;
  operation: string;
  args: unknown;
  query: (args: unknown) => Promise<unknown>;
}

/** Minimal surface of an interactive transaction client. */
type TxLike = Record<string, unknown> & {
  $executeRaw: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<number>;
  $queryRaw: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
};

/** Minimal surface of a PrismaClient, so the kernel avoids generated types. */
interface PrismaLike {
  $transaction: <T>(
    fn: (tx: TxLike) => Promise<T>,
    options?: { timeout?: number; maxWait?: number; isolationLevel?: 'RepeatableRead' },
  ) => Promise<T>;
}

const asArgs = (value: unknown): AnyArgs => (value ?? {}) as AnyArgs;

function assertTenant(model: string, tenantId: string | null, row: AnyArgs): void {
  const supplied = row?.[TENANT_FIELD];
  if (supplied !== undefined && supplied !== tenantId) {
    throw new TenantMismatchError(model, tenantId ?? 'platform', String(supplied));
  }
}

function stampWrite(model: string, tenantId: string | null, data: unknown): unknown {
  if (Array.isArray(data)) {
    return data.map((row) => {
      const r = asArgs(row);
      assertTenant(model, tenantId, r);
      return { ...r, [TENANT_FIELD]: tenantId };
    });
  }
  const row = asArgs(data);
  assertTenant(model, tenantId, row);
  return { ...row, [TENANT_FIELD]: tenantId };
}

/**
 * Rewrites one operation so it is tenant-scoped, and returns the operation name
 * to invoke (which may differ, see UNIQUE_OPS).
 */
function scopeArgs(
  model: string,
  operation: string,
  args: AnyArgs,
  tenantId: string | null,
): { operation: string; args: AnyArgs } {
  const next: AnyArgs = { ...asArgs(args) };

  if (operation in UNIQUE_OPS) {
    next.where = { ...asArgs(next.where), [TENANT_FIELD]: tenantId };
    return { operation: UNIQUE_OPS[operation]!, args: next };
  }

  if (WHERE_OPS.has(operation)) {
    next.where = { ...asArgs(next.where), [TENANT_FIELD]: tenantId };
  }

  if (operation === 'create' || operation === 'createMany' || operation === 'createManyAndReturn') {
    next.data = stampWrite(model, tenantId, next.data);
  }

  if (operation === 'upsert') {
    next.where = { ...asArgs(next.where), [TENANT_FIELD]: tenantId };
    next.create = stampWrite(model, tenantId, next.create);
  }

  return { operation, args: next };
}

/**
 * Wraps a base PrismaClient with the tenancy extension.
 *
 * Global (non-tenant-scoped) models get no filter — reference data such as
 * subscription_plans has no tenant column. Inside a unit of work they still run
 * on its transaction: `organizations` is global here (ADR-010 L-6) but its RLS
 * policy reads the setting that only that transaction carries, and so do the
 * tenant overrides in `feature_flags`.
 */
export function withTenancy<T extends { $extends: (ext: unknown) => unknown }>(prisma: T): T {
  return prisma.$extends({
    name: 'kf-tenancy',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }: TenancyHookArgs) {
          const store = getTenantStore();
          if (!TENANT_SCOPED_MODELS.has(model)) {
            const onTx = (store?.tx as Record<string, Delegate> | undefined)?.[clientKey(model)];
            return onTx ? onTx[operation]!(asArgs(args)) : query(args);
          }

          // Layer 1. Throws before any SQL is emitted (acceptance criterion 1).
          if (!store) {
            throw new TenantContextMissingError(model, operation);
          }

          // Layer 2.
          const scoped = scopeArgs(model, operation, asArgs(args), store.tenantId);

          // Route onto the transaction that issued SET LOCAL, so layer 3 applies.
          const delegate = (store.tx as Record<string, Delegate>)[clientKey(model)];
          if (!delegate) throw new TenantContextMissingError(model, operation);
          return delegate[scoped.operation]!(scoped.args);
        },
      },
    },
  }) as unknown as T;
}

export interface WithTenantOptions {
  /** Diagnostics only. Never a trust boundary — see ADR-010. */
  origin?: TenantStore['origin'];
  /** Interactive transaction ceiling, ms. */
  timeout?: number;
  maxWait?: number;
  /** Everything is read as it was at one moment, however long it takes. */
  snapshot?: boolean;
  /** The caller is platform staff. It opens only while this grant of theirs does. */
  grant?: { readonly id: string; readonly userId: string };
}

/**
 * The tenant id is set FROM the row of the grant. When that is over, nothing is set, and
 * row-level security shows nothing (KF-S7-PLAT-002).
 */
async function enterUnder(
  tx: TxLike,
  tenantId: string,
  grant: NonNullable<WithTenantOptions['grant']>,
): Promise<void> {
  await tx.$executeRaw`SELECT set_config('app.platform', 'on', true)`;
  const entered = (await tx.$queryRaw`
    SELECT set_config('app.tenant_id', tenant_id::text, true)
      FROM break_glass_grants
     WHERE id = ${grant.id}::uuid AND requested_by = ${grant.userId}::uuid
       AND tenant_id = ${tenantId}::uuid AND closed_at IS NULL AND expires_at > now()`) as unknown[];
  await tx.$executeRaw`SELECT set_config('app.platform', '', true)`;
  if (entered.length === 0) throw new BreakGlassEndedError();
}

/**
 * Opens a tenant unit of work.
 *
 * Everything inside `fn` — however deep — is scoped to `tenantId` with no
 * further ceremony. This is the ONLY supported way to touch a tenant-scoped
 * model; see ADR-010 for the rules.
 *
 * `set_config(..., true)` is the function form of `SET LOCAL`: transaction-
 * scoped, so it is discarded when the transaction ends and cannot survive a
 * connection returning to the pool. It is parameterised rather than
 * interpolated — a tenant id reaching SQL as a literal would be an injection
 * point on the one value the whole isolation model depends on.
 *
 * `async () => fn()` is not redundant. A Prisma query is lazy and runs when it is
 * awaited; if `fn` returns one un-awaited, `async` makes that await happen inside
 * the context instead of after it.
 */
export async function withTenant<T>(
  prisma: PrismaLike,
  tenantId: string,
  fn: () => Promise<T>,
  options: WithTenantOptions = {},
): Promise<T> {
  return prisma.$transaction(
    async (tx: TxLike) => {
      if (options.grant) await enterUnder(tx, tenantId, options.grant);
      else await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}::text, true)`;
      return runWithTenantStore({ tenantId, tx, origin: options.origin ?? 'system' }, async () =>
        fn(),
      );
    },
    {
      timeout: options.timeout ?? 15_000,
      maxWait: options.maxWait ?? 5_000,
      ...(options.snapshot && { isolationLevel: 'RepeatableRead' }),
    },
  );
}

/**
 * Opens a PLATFORM unit of work: rows that belong to no tenant, and nothing else.
 *
 * It sets `app.platform` and leaves `app.tenant_id` unset, so on a
 * `TENANT_OR_PLATFORM` table the policy admits NULL-tenant rows only, and on a
 * `TENANT_STANDARD` table it admits nothing. The one cross-tenant read is the
 * registry itself: `organizations` can be listed, not changed. What is inside a
 * tenant is NOT reachable from here. That is break-glass (BR-17), which is audited and
 * time-boxed: `withTenant` with a `grant`.
 *
 * Used for platform staff accounts and for audit entries that have no tenant,
 * such as a failed login for an unknown address.
 */
export async function withPlatform<T>(
  prisma: PrismaLike,
  fn: () => Promise<T>,
  options: WithTenantOptions = {},
): Promise<T> {
  return prisma.$transaction(
    async (tx: TxLike) => {
      await tx.$executeRaw`SELECT set_config('app.platform', 'on', true)`;
      return runWithTenantStore(
        { tenantId: null, tx, origin: options.origin ?? 'system' },
        async () => fn(),
      );
    },
    { timeout: options.timeout ?? 15_000, maxWait: options.maxWait ?? 5_000 },
  );
}
