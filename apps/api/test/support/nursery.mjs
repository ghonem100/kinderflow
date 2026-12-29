/** A nursery with children, driven over HTTP like the clients do. */
import assert from 'node:assert/strict';

export const refused = (res, status, code, pointer) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  if (code !== undefined) assert.equal(res.body.code, code);
  if (pointer !== undefined) assert.equal(res.body.errors?.[0]?.pointer, pointer);
};
export const ok = (res, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body?.data;
};
/** A pickup list without the primary guardian, who is on every one (DISC-042). */
export const others = (pickups) =>
  pickups.filter((row) => (row.pickup ?? row).full_name !== 'Mona Ali');
export const iso = (date) => date.toISOString().slice(0, 10);
export const monthsAgo = (months) => {
  const date = new Date();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - months);
  return iso(date);
};

export const keysOf = (value) =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([key, inner]) => [key, ...keysOf(inner)])
    : [];

export function nurseryKit(kf) {
  /** A nursery with a plan, a branch and a classroom of `seats` for 24 to 36 months. */
  async function nursery({ seats = 12, maxChildren = null } = {}) {
    const { id } = await kf.tenant();
    await kf.settings(id);
    await kf.sql(
      `INSERT INTO subscriptions (tenant_id, plan_id, starts_at, limit_overrides, updated_at)
     SELECT $1, id, now() - interval '1 day', $2, now() FROM subscription_plans WHERE code = 'SMALL'`,
      [id, { max_children: maxChildren }],
    );
    const branch = await kf.branch(id);
    const room = await kf.classroom(id, branch);
    await kf.sql('UPDATE classrooms SET capacity = $2 WHERE id = $1', [room, seats]);
    const client = async (user) => {
      const { access: token } = await kf.signIn(user);
      const call =
        (method) =>
        (path, body, version, headers = {}) =>
          kf.request(method, path, {
            token,
            body,
            headers: {
              ...headers,
              ...(version === undefined ? {} : { 'if-match': `"${version}"` }),
            },
          });
      return {
        user,
        get: call('GET'),
        post: call('POST'),
        patch: call('PATCH'),
        put: call('PUT'),
        delete: call('DELETE'),
      };
    };
    const as = async (role, scope) => {
      const user = await kf.user({ tenantId: id, role: null });
      await kf.grant(user, role, scope);
      return client(user);
    };
    const form = (more = {}) => ({
      name: { ar: 'ليلى أحمد', en: 'Laila Ahmed' },
      date_of_birth: monthsAgo(30),
      branch_id: branch,
      classroom_id: room,
      guardians: [
        {
          profile: { full_name: 'Mona Ali', phone: '+201001234567' },
          relationship: 'MOTHER',
          is_primary: true,
        },
      ],
      ...more,
    });
    const manager = await as('BRANCH_MANAGER', { branchId: branch });
    const admit = async (more) => ok(await manager.post('/children', form(more)), 201);
    const guardiansOf = async (childId) => ok(await manager.get(`/children/${childId}/guardians`));
    /** Signs a guardian in as a parent, without the email. */
    const parentOf = async (childId) => {
      const [{ guardian }] = await guardiansOf(childId);
      const user = await kf.user({ tenantId: id, role: 'PARENT' });
      await kf.sql('UPDATE guardians SET user_id = $2 WHERE id = $1', [guardian.id, user.id]);
      return { ...(await client(user)), guardianId: guardian.id };
    };
    return { id, branch, room, as, client, form, manager, admit, guardiansOf, parentOf };
  }
  const eventsOf = async (tenantId, type) =>
    (
      await kf.sql(
        'SELECT data FROM outbox_events WHERE tenant_id = $1 AND type = $2 ORDER BY id',
        [tenantId, type],
      )
    ).map(({ data }) => data);

  return { nursery, eventsOf };
}
