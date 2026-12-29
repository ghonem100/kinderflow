/**
 * KF-S0-RLS-003 — tenant isolation harness.
 *
 * Attempts cross-tenant access for every registered tenant table (SQL level, as
 * `kf_api`) and accounts for every OpenAPI operation (API level), then returns
 * a report. It does not assert by itself: the suites decide what a report must
 * look like, which is what lets the meta-test point the same code at
 * deliberately leaky fixtures and demand that it goes red.
 *
 * WHAT IS CHECKED PER TENANT TABLE
 *
 *   static   S1 RLS enabled · S2 RLS FORCED · S3 a policy that reads
 *            `app.tenant_id`, and no permissive policy (USING or WITH CHECK)
 *            that does not. Only policies that reach a runtime role count:
 *            one written `TO kf_resolver` belongs to a lookup function (ADR-012)
 *   dynamic  as kf_api, with fixture rows for tenants A and B present:
 *            P1 no context            -> zero rows (fail closed, ADR-010 T-2)
 *            P2 context A             -> own rows visible (else P3–P6 are vacuous)
 *            P3 context A             -> zero rows of any other tenant
 *            P4 context A, UPDATE B   -> 0 rows affected
 *            P5 context A, DELETE B   -> 0 rows affected
 *            P6 context A, INSERT B   -> rejected by WITH CHECK (42501)
 *            P7 context A, move own row to B -> rejected by WITH CHECK (42501)
 *
 *   append-only tables (fixture `appendOnly`): kf_api holds no INSERT, UPDATE or
 *            DELETE at all, so
 *            A1 each of the three is refused for lack of privilege, own rows included
 *            P6 runs through the table's insert function instead
 *   nullable tenant (fixture `platformRow`): a platform row (NULL tenant) exists
 *            too, so P1 and P3 prove tenants cannot see it, and
 *            P8 a platform context sees platform rows and no tenant's
 *
 *   tenant root (fixture `tenantColumn: 'id'`): `organizations` is the tenant, so
 *            it has no tenant_id column and is global in the manifest (ADR-010
 *            L-6). Same checks, on `id`. With `platformRegistry` a platform
 *            context may also read it, SELECT only: S3 allows that one policy, and
 *            P8 a platform context sees every tenant and can change none
 *
 *   partitions of a tenant table: S4 no runtime role holds a grant on one, since
 *            naming a partition directly skips the parent's policy
 *
 * WHAT IS CHECKED ONCE
 *
 *   G1 the probing role is kf_api, not superuser, not BYPASSRLS
 *   G2 `app.tenant_id` does not survive a committed transaction on the same
 *      connection (pool checkout boundary, ADR-010 probe 2)
 *
 * WHAT IS CHECKED PER PROBED OPERATION, as every role of both tenants
 *
 *   404 and one SEC-PERM-003 for a role that holds the permission. The other roles are
 *   stopped before any record is looked up: 403 without the permission, and 404 for
 *   platform staff, who reach a tenant only through break-glass
 *
 * COVERAGE (uncovered = failure, requirement 5)
 *
 *   · a table with a `tenant_id` column that the manifest does not call tenant-scoped
 *   · a table the manifest classifies neither way
 *   · a global table with a policy on `app.tenant_id` and no fixture for it
 *   · a manifest tenant table that has no fixture in coverage.mjs, or no table
 *   · an operation with a real permission code that has neither a probe nor an
 *     exemption; a probe or exemption naming an operation that does not exist
 */
import { withClient } from './db.mjs';

const RLS_VIOLATION = '42501';
const IGNORED_TABLES = new Set(['_prisma_migrations']);
const SENTINEL_PERMISSIONS = new Set(['public', 'authenticated']);

const ident = (name) => `"${String(name).replaceAll('"', '""')}"`;

async function inTenant(client, tenantId, fn, { commit = false, platform = false } = {}) {
  await client.query('BEGIN');
  try {
    if (tenantId) await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
    if (platform) await client.query(`SELECT set_config('app.platform', 'on', true)`);
    const out = await fn();
    await client.query(commit ? 'COMMIT' : 'ROLLBACK');
    return out;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

/**
 * `returning` is for seeding only. A probe must NOT use RETURNING: PostgreSQL
 * checks the returned row against the SELECT policy and raises 42501 for it,
 * which would let a WITH CHECK (true) leak pass as a "rejected" insert.
 */
function insertSql(qualified, row, { returning = false } = {}) {
  const cols = Object.keys(row);
  return {
    text: `INSERT INTO ${qualified} (${cols.map(ident).join(', ')})
           VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})${returning ? ' RETURNING *' : ''}`,
    values: Object.values(row),
  };
}

/** Runs `fn`, expecting PostgreSQL to refuse it on RLS grounds. Returns a failure or null. */
async function expectRlsRejection(fn) {
  try {
    await fn();
    return 'succeeded — the WITH CHECK clause admitted another tenant';
  } catch (error) {
    if (error.code === RLS_VIOLATION && /row-level security/i.test(error.message)) return null;
    return `failed for the wrong reason (${error.code}: ${error.message}) — the probe is inconclusive`;
  }
}

async function staticChecks(client, schema, table, fixture) {
  const failures = [];
  const { rows: cls } = await client.query(
    `SELECT c.relrowsecurity, c.relforcerowsecurity
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relname = $2`,
    [schema, table],
  );
  if (!cls[0]?.relrowsecurity) failures.push(['S1', 'row level security is not enabled']);
  if (!cls[0]?.relforcerowsecurity)
    failures.push(['S2', 'row level security is not FORCED (Blueprint §4: owner must not bypass)']);

  const { rows: policies } = await client.query(
    `SELECT policyname, permissive, cmd, qual, with_check
       FROM pg_policies
      WHERE schemaname = $1 AND tablename = $2
        AND roles && ARRAY['public', 'kf_api', 'kf_worker']::name[]`,
    [schema, table],
  );
  const readsTenant = (expr) => expr != null && /current_setting\('app\.tenant_id'/.test(expr);
  if (!policies.some((p) => p.cmd === 'ALL' && readsTenant(p.qual))) {
    failures.push(['S3', "no FOR ALL policy filters on current_setting('app.tenant_id')"]);
  }
  const isRegistry = (p) =>
    fixture.platformRegistry &&
    p.cmd === 'SELECT' &&
    p.qual === "(current_setting('app.platform'::text, true) = 'on'::text)";
  for (const p of policies.filter((x) => x.permissive === 'PERMISSIVE' && !isRegistry(x))) {
    if (p.qual != null && !readsTenant(p.qual))
      failures.push([
        'S3',
        `permissive policy "${p.policyname}" USING (${p.qual}) ignores app.tenant_id`,
      ]);
    if (p.with_check != null && !readsTenant(p.with_check))
      failures.push([
        'S3',
        `permissive policy "${p.policyname}" WITH CHECK (${p.with_check}) ignores app.tenant_id`,
      ]);
  }
  const { rows: partitions } = await client.query(
    `SELECT p.relname, r.rolname
       FROM pg_inherits i
       JOIN pg_class p ON p.oid = i.inhrelid
       JOIN pg_class c ON c.oid = i.inhparent
       JOIN pg_namespace n ON n.oid = c.relnamespace
       CROSS JOIN (SELECT unnest(ARRAY['kf_api', 'kf_worker']) AS rolname) r
      WHERE n.nspname = $1 AND c.relname = $2
        AND has_table_privilege(r.rolname, p.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')`,
    [schema, table],
  );
  for (const p of partitions)
    failures.push(['S4', `partition ${p.relname} is directly accessible to ${p.rolname}`]);
  return failures;
}

/** A1: every direct write is refused for lack of privilege, not merely filtered. */
async function appendOnlyProbes(api, qualified, tenantA, row) {
  const failures = [];
  const insert = insertSql(qualified, row);
  for (const [verb, text, values] of [
    ['INSERT', insert.text, insert.values],
    ['UPDATE', `UPDATE ${qualified} SET tenant_id = tenant_id`, []],
    ['DELETE', `DELETE FROM ${qualified}`, []],
  ]) {
    try {
      await inTenant(api, tenantA.id, () => api.query(text, values));
      failures.push(['A1', `append-only, but kf_api may ${verb}`]);
    } catch (error) {
      if (error.code !== RLS_VIOLATION || !/permission denied/i.test(error.message))
        failures.push(['A1', `${verb} probe inconclusive (${error.code}: ${error.message})`]);
    }
  }
  return failures;
}

async function dynamicProbes(api, apiUrl, qualified, fixture, tenantA, tenantB, ownRow) {
  const failures = [];
  const tenant = fixture.tenantColumn ?? 'tenant_id';
  const count = async (where = 'TRUE', values = []) =>
    (await api.query(`SELECT count(*)::int AS n FROM ${qualified} WHERE ${where}`, values)).rows[0]
      .n;

  // P1 on a FRESH connection, where the setting has never existed and
  // current_setting(..., true) is NULL — the state a fail-open policy exploits.
  const p1 = await withClient(apiUrl, (fresh) =>
    fresh.query(`SELECT count(*)::int AS n FROM ${qualified}`).then((r) => r.rows[0].n),
  );
  if (p1 !== 0)
    failures.push(['P1', `${p1} row(s) visible with no tenant context — not fail-closed`]);

  // P1b on a REUSED connection. Once a session has set app.tenant_id, the
  // setting reverts to '' (not NULL) after COMMIT, so a TENANT_STANDARD policy
  // evaluates ''::uuid and raises 22P02. That is still closed — no row leaves —
  // so either zero rows or 22P02 passes; any row fails.
  try {
    const n = await inTenant(api, null, () => count());
    if (n !== 0)
      failures.push(['P1', `${n} row(s) visible with no context on a reused connection`]);
  } catch (error) {
    if (error.code !== '22P02')
      failures.push([
        'P1',
        `unscoped read on a reused connection failed unexpectedly: ${error.message}`,
      ]);
  }

  await inTenant(api, tenantA.id, async () => {
    const own = await count(`${tenant} = $1`, [tenantA.id]);
    if (own === 0)
      failures.push([
        'P2',
        'tenant A cannot see its own fixture row — every other probe would be vacuous',
      ]);
    const foreign = await count(`${tenant} IS DISTINCT FROM $1`, [tenantA.id]);
    if (foreign !== 0)
      failures.push(['P3', `tenant A sees ${foreign} row(s) belonging to another tenant`]);
  });

  if (fixture.platformRow) {
    await inTenant(
      api,
      null,
      async () => {
        if ((await count('tenant_id IS NULL')) === 0)
          failures.push(['P8', 'a platform context cannot see the platform row — P8 is vacuous']);
        const n = await count('tenant_id IS NOT NULL');
        if (n !== 0) failures.push(['P8', `a platform context sees ${n} tenant row(s)`]);
      },
      { platform: true },
    );
  }

  if (fixture.platformRegistry) {
    await inTenant(
      api,
      null,
      async () => {
        if ((await count(`${tenant} = ANY($1)`, [[tenantA.id, tenantB.id]])) !== 2)
          failures.push(['P8', 'a platform context cannot list both tenants']);
        const u = await api.query(`UPDATE ${qualified} SET ${tenant} = ${tenant}`);
        const x = await api.query(`DELETE FROM ${qualified}`);
        if (u.rowCount + x.rowCount !== 0)
          failures.push(['P8', 'a platform context can change a tenant, not only list it']);
      },
      { platform: true },
    );
  }

  if (fixture.appendOnly) {
    failures.push(
      ...(await appendOnlyProbes(api, qualified, tenantA, fixture.row(tenantA.id, ownRow.refsA))),
    );
    const forged = await expectRlsRejection(() =>
      inTenant(api, tenantA.id, () => {
        const q = fixture.appendOnly(fixture.row(tenantB.id, ownRow.refsB));
        return api.query(q.text, q.values);
      }),
    );
    if (forged) failures.push(['P6', `appending a tenant B row under tenant A ${forged}`]);
    return failures;
  }

  const upd = await inTenant(api, tenantA.id, () =>
    api.query(`UPDATE ${qualified} SET ${tenant} = ${tenant} WHERE ${tenant} = $1`, [tenantB.id]),
  );
  if (upd.rowCount !== 0)
    failures.push(['P4', `tenant A updated ${upd.rowCount} of tenant B's row(s)`]);

  const del = await inTenant(api, tenantA.id, () =>
    api.query(`DELETE FROM ${qualified} WHERE ${tenant} = $1`, [tenantB.id]),
  );
  if (del.rowCount !== 0)
    failures.push(['P5', `tenant A deleted ${del.rowCount} of tenant B's row(s)`]);

  const ins = await expectRlsRejection(() =>
    inTenant(api, tenantA.id, () => {
      const q = insertSql(qualified, fixture.row(tenantB.id, ownRow.refsB));
      return api.query(q.text, q.values);
    }),
  );
  if (ins) failures.push(['P6', `INSERT of a tenant B row under tenant A ${ins}`]);

  const hop = await expectRlsRejection(() =>
    inTenant(api, tenantA.id, async () => {
      // No WHERE on purpose. A WHERE that reads a column makes PostgreSQL also
      // check the NEW row against the SELECT policy, which would mask a
      // WITH CHECK (true) leak. RLS already limits this to A's own rows, and
      // the transaction is rolled back.
      const r = await api.query(`UPDATE ${qualified} SET ${tenant} = $1`, [tenantB.id]);
      if (r.rowCount === 0) {
        const e = new Error('no own row to move');
        e.code = 'NOROW';
        throw e;
      }
    }),
  );
  if (hop) failures.push(['P7', `moving a tenant A row to tenant B ${hop}`]);

  return failures;
}

/**
 * Probes for a GLOBAL table whose rows may be one tenant's override.
 *   T1 no context (fresh connection) -> no tenant override visible
 *   T2 context A -> own override visible, no other tenant's
 *   T3 context A -> writing an override for tenant B is refused (42501,
 *      whether by policy or by missing grant)
 */
async function twoTierProbes(api, apiUrl, qualified, fixture, tenantA, tenantB) {
  const failures = [];
  const t1 = await withClient(apiUrl, (fresh) =>
    fresh
      .query(`SELECT count(*)::int AS n FROM ${qualified} WHERE tenant_id IS NOT NULL`)
      .then((r) => r.rows[0].n),
  );
  if (t1 !== 0)
    failures.push(['T1', `${t1} tenant override row(s) visible with no tenant context`]);

  await inTenant(api, tenantA.id, async () => {
    const { rows } = await api.query(
      `SELECT count(*) FILTER (WHERE tenant_id = $1)::int AS own,
              count(*) FILTER (WHERE tenant_id <> $1)::int AS foreign
         FROM ${qualified}`,
      [tenantA.id],
    );
    if (rows[0].own === 0)
      failures.push(['T2', 'tenant A cannot see its own override — probe is vacuous']);
    if (rows[0].foreign !== 0)
      failures.push(['T2', `tenant A sees ${rows[0].foreign} override row(s) of another tenant`]);
  });

  try {
    await inTenant(api, tenantA.id, () => {
      const q = insertSql(qualified, fixture.row(tenantB.id));
      return api.query(q.text, q.values);
    });
    failures.push(['T3', 'kf_api under tenant A wrote an override row for tenant B']);
  } catch (error) {
    if (error.code !== RLS_VIOLATION)
      failures.push(['T3', `write probe inconclusive (${error.code}: ${error.message})`]);
  }
  return failures;
}

/**
 * @param {object} opts
 * @param {{ migrator: string, api: string }} opts.urls
 * @param {string} [opts.schema]
 * @param {ReadonlySet<string>} opts.tenantTables   manifest TENANT_SCOPED_TABLES
 * @param {ReadonlySet<string>} opts.globalTables   manifest GLOBAL_TABLES
 * @param {ReadonlyArray<{table: string, row: Function}>} opts.fixtures
 * @param {ReadonlyArray<{operationId: string, permissionCode: string}>} opts.operations
 * @param {Record<string, Function>} opts.endpointProbes
 * @param {Record<string, string>} opts.endpointExemptions
 * @param {(role: string, permission: string) => [number, string | undefined]} [opts.expected]
 *        the status and alarm a role must get from a probed operation
 * @param {ReadonlyArray<{table: string, row: Function}>} [opts.twoTierFixtures]
 * @param {Record<string, object>} [opts.globalRefs]   a seeded row per reference table, for `refs`
 * @param {[object, object]} opts.tenants
 */
export async function runHarness(opts) {
  const {
    urls,
    schema = 'public',
    tenantTables,
    globalTables,
    fixtures,
    operations,
    endpointProbes,
    endpointExemptions,
    twoTierFixtures = [],
    globalRefs = {},
    expected = () => [404, 'SEC-PERM-003'],
    tenants: [tenantA, tenantB],
  } = opts;

  const failures = [];
  const fail = (subject, check, message) => failures.push({ subject, check, message });
  const tables = [];
  const endpoints = [];

  // -- seeding, as kf_migrator through ADR-010 §7 path (i) ------------------
  const seeded = new Map(); // table -> { A: row, B: row, refsB }
  const seedErrors = new Map();
  const fixtureByTable = new Map(fixtures.map((f) => [f.table, f]));
  // The tenant root is global in the manifest and probed like a tenant table.
  const isRoot = (table) =>
    globalTables.has(table) && fixtureByTable.get(table)?.tenantColumn !== undefined;
  const probed = new Set([...tenantTables, ...fixtures.map((f) => f.table).filter(isRoot)]);
  await withClient(urls.migrator, async (mig) => {
    const refs = { [tenantA.id]: { ...globalRefs }, [tenantB.id]: { ...globalRefs } };
    for (const fixture of fixtures) {
      if (!probed.has(fixture.table)) continue;
      const qualified = `${ident(schema)}.${ident(fixture.table)}`;
      try {
        const rows = {};
        for (const t of [tenantA, tenantB]) {
          rows[t.label] = await inTenant(
            mig,
            t.id,
            async () => {
              const q = insertSql(qualified, fixture.row(t.id, refs[t.id]), { returning: true });
              const [row] = (await mig.query(q.text, q.values)).rows;
              const next = fixture.andThen?.(row, refs[t.id]);
              if (next) await mig.query(next.text, next.values);
              return row;
            },
            { commit: true },
          );
          refs[t.id][fixture.table] = rows[t.label];
        }
        if (fixture.platformRow) {
          await inTenant(
            mig,
            null,
            () => {
              const q = insertSql(qualified, fixture.row(null, {}));
              return mig.query(q.text, q.values);
            },
            { commit: true, platform: true },
          );
        }
        seeded.set(fixture.table, { ...rows, refsA: refs[tenantA.id], refsB: refs[tenantB.id] });
      } catch (error) {
        seedErrors.set(fixture.table, `${error.code ?? ''} ${error.message}`.trim());
      }
    }
  });

  await withClient(urls.api, async (api) => {
    // -- G1 -----------------------------------------------------------------
    const { rows: who } = await api.query(
      `SELECT current_user AS name, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    );
    if (who[0].name !== 'kf_api' || who[0].rolsuper || who[0].rolbypassrls) {
      fail(
        '(harness)',
        'G1',
        `probing as ${who[0].name} (super=${who[0].rolsuper}, bypassrls=${who[0].rolbypassrls}); must be plain kf_api`,
      );
    }

    // -- discovery & classification ----------------------------------------
    const { rows: present } = await api.query(
      `SELECT c.relname AS table,
              EXISTS (SELECT 1 FROM pg_attribute a
                       WHERE a.attrelid = c.oid AND a.attname = 'tenant_id'
                         AND NOT a.attisdropped) AS has_tenant_id,
              EXISTS (SELECT 1 FROM pg_policies p
                       WHERE p.schemaname = n.nspname AND p.tablename = c.relname
                         AND concat(p.qual, p.with_check) LIKE '%app.tenant_id%')
                AS has_tenant_policy
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = $1 AND c.relkind IN ('r', 'p') AND NOT c.relispartition
        ORDER BY c.relname`,
      [schema],
    );
    const inDb = new Set(present.map((r) => r.table));
    const twoTier = [];

    for (const { table, has_tenant_id, has_tenant_policy } of present) {
      if (IGNORED_TABLES.has(table) || tenantTables.has(table)) continue;
      if (has_tenant_id && globalTables.has(table)) {
        twoTier.push(table);
      } else if (has_tenant_id) {
        fail(
          table,
          'COVERAGE',
          'has a tenant_id column but the model manifest does not mark it tenant-scoped',
        );
        tables.push({ table, covered: false });
      } else if (!globalTables.has(table)) {
        fail(
          table,
          'COVERAGE',
          'is classified neither tenant-scoped nor global in the model manifest',
        );
        tables.push({ table, covered: false });
      } else if (has_tenant_policy && !isRoot(table)) {
        fail(
          table,
          'COVERAGE',
          'is global but its policy reads app.tenant_id, and it has no fixture with a tenantColumn',
        );
        tables.push({ table, covered: false });
      }
    }
    for (const fixture of fixtures) {
      if (!probed.has(fixture.table))
        fail(
          fixture.table,
          'COVERAGE',
          'has a fixture in coverage.mjs but is not a manifest tenant table (stale entry)',
        );
    }

    // -- per tenant table ---------------------------------------------------
    for (const table of [...probed].sort()) {
      const entry = { table, covered: false, failed: [] };
      tables.push(entry);
      const record = (check, message) => {
        entry.failed.push(check);
        fail(table, check, message);
      };
      if (!inDb.has(table)) {
        record('COVERAGE', 'is tenant-scoped in the manifest but does not exist in the database');
        continue;
      }
      const fixture = fixtureByTable.get(table);
      if (!fixture) {
        record('COVERAGE', 'has no isolation fixture in apps/api/test/isolation/coverage.mjs');
        continue;
      }
      entry.covered = true;
      for (const [check, message] of await staticChecks(api, schema, table, fixture))
        record(check, message);
      if (seedErrors.has(table)) {
        record(
          'SEED',
          `fixture rows could not be written as kf_migrator: ${seedErrors.get(table)}`,
        );
        continue;
      }
      const qualified = `${ident(schema)}.${ident(table)}`;
      for (const [check, message] of await dynamicProbes(
        api,
        urls.api,
        qualified,
        fixture,
        tenantA,
        tenantB,
        seeded.get(table),
      ))
        record(check, message);
    }

    // -- two-tier global tables (nullable tenant_id overrides) -----------------
    const twoTierByTable = new Map(twoTierFixtures.map((f) => [f.table, f]));
    for (const f of twoTierFixtures) {
      if (!twoTier.includes(f.table))
        fail(
          f.table,
          'COVERAGE',
          'has a two-tier fixture but is not a global table with a tenant_id column (stale entry)',
        );
    }
    for (const table of twoTier) {
      const entry = { table, covered: false, failed: [], kind: 'two-tier' };
      tables.push(entry);
      const record = (check, message) => {
        entry.failed.push(check);
        fail(table, check, message);
      };
      const fixture = twoTierByTable.get(table);
      if (!fixture) {
        record(
          'COVERAGE',
          'is global but carries tenant_id overrides and has no TWO_TIER_FIXTURES entry in coverage.mjs',
        );
        continue;
      }
      entry.covered = true;
      const qualified = `${ident(schema)}.${ident(table)}`;
      try {
        await withClient(urls.migrator, async (mig) => {
          for (const t of [tenantA, tenantB]) {
            await inTenant(
              mig,
              t.id,
              () => {
                const q = insertSql(qualified, fixture.row(t.id));
                return mig.query(q.text, q.values);
              },
              { commit: true },
            );
          }
        });
      } catch (error) {
        record('SEED', `override rows could not be written as kf_migrator: ${error.message}`);
        continue;
      }
      for (const [check, message] of await twoTierProbes(
        api,
        urls.api,
        qualified,
        fixture,
        tenantA,
        tenantB,
      ))
        record(check, message);
    }

    // -- G2: context does not survive the transaction ------------------------
    await inTenant(api, tenantA.id, async () => {}, { commit: true });
    const { rows: leak } = await api.query(`SELECT current_setting('app.tenant_id', true) AS v`);
    if (leak[0].v)
      fail(
        '(harness)',
        'G2',
        `app.tenant_id='${leak[0].v}' survived COMMIT on the same connection`,
      );
  });

  // -- endpoints ------------------------------------------------------------
  const known = new Set(operations.map((o) => o.operationId));
  for (const name of [...Object.keys(endpointProbes), ...Object.keys(endpointExemptions)]) {
    if (!known.has(name))
      fail(name, 'COVERAGE', 'probe/exemption names an operation that is not in the OpenAPI spec');
  }
  for (const op of [...operations].sort((a, b) => a.operationId.localeCompare(b.operationId))) {
    const row = {
      operationId: op.operationId,
      permissionCode: op.permissionCode,
      covered: true,
      how: '',
    };
    endpoints.push(row);
    if (endpointProbes[op.operationId]) {
      row.how = 'probed';
      for (const [caller, victim] of [
        [tenantA, tenantB],
        [tenantB, tenantA],
      ]) {
        for (const user of caller.users) {
          const res = await endpointProbes[op.operationId]({
            caller: user,
            victim,
            role: user.role,
          });
          const [status, tripwire] = expected(user.role, op.permissionCode);
          if (res.status !== status || res.tripwire !== tripwire) {
            row.covered = false;
            fail(
              op.operationId,
              'API',
              `${user.role}@${caller.label} -> tenant ${victim.label}: got ${res.status}/${res.tripwire ?? 'no tripwire'}, expected ${status}/${tripwire ?? 'no tripwire'}`,
            );
          }
        }
      }
    } else if (SENTINEL_PERMISSIONS.has(op.permissionCode)) {
      row.how = `${op.permissionCode} — carries no tenant authority`;
    } else if (endpointExemptions[op.operationId]) {
      row.how = `exempt — ${endpointExemptions[op.operationId]}`;
    } else {
      row.covered = false;
      row.how = 'UNCOVERED';
      fail(
        op.operationId,
        'COVERAGE',
        `permission ${op.permissionCode} reaches tenant data but has no isolation probe or exemption`,
      );
    }
  }

  return { ok: failures.length === 0, failures, tables, endpoints };
}

/** Markdown report: coverage tables, then every failure by subject. */
export function formatReport(report) {
  const lines = ['## Tenant isolation harness (KF-S0-RLS-003)', ''];
  const probed = report.tables.filter((t) => t.failed);
  const coveredT = probed.filter((t) => t.covered).length;
  const coveredE = report.endpoints.filter((e) => e.covered).length;
  lines.push(
    `**Result:** ${report.ok ? 'PASS' : 'FAIL'} · tables probed ${coveredT}/${probed.length} · operations accounted for ${coveredE}/${report.endpoints.length}`,
    '',
    '| Table | Kind | Covered | Failed checks |',
    '| --- | --- | --- | --- |',
    ...report.tables.map(
      (t) =>
        `| ${t.table} | ${t.kind ?? (t.failed ? 'tenant-scoped' : 'unclassified')} | ${t.covered ? 'yes' : 'NO'} | ${(t.failed ?? ['COVERAGE']).join(', ') || '—'} |`,
    ),
    '',
    '| Operation | Permission | Covered | How |',
    '| --- | --- | --- | --- |',
    ...report.endpoints.map(
      (e) => `| ${e.operationId} | ${e.permissionCode} | ${e.covered ? 'yes' : 'NO'} | ${e.how} |`,
    ),
  );
  if (report.failures.length) {
    lines.push('', '### Failures', '');
    for (const f of report.failures) lines.push(`- **${f.subject}** [${f.check}] ${f.message}`);
  }
  return `${lines.join('\n')}\n`;
}
