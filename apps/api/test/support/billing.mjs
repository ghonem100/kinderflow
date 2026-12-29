/** A family with issued invoices, and what may be done with them over HTTP. */
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

import { nurseryKit, ok } from './nursery.mjs';

export const key = () => ({ 'idempotency-key': randomUUID() });

export function billingKit(kf) {
  const { nursery } = nurseryKit(kf);

  /** A nursery with a child and its guardian, and a way to give them issued invoices. */
  async function family() {
    const kit = await nursery();
    const owner = await kit.as('OWNER');
    const accountant = await kit.as('ACCOUNTANT');
    const child = await kit.admit();
    const [{ guardian }] = await kit.guardiansOf(child.id);
    let made = 0;
    /** `due` days from now. Straight into the tables: how it is made is tested elsewhere. */
    const invoice = async (minor, { due = 7, of = child, cycle } = {}) => {
      made += 1;
      const [row] = await kf.sql(
        `INSERT INTO invoices (tenant_id, child_id, branch_id, cycle, period_from, period_to,
                             currency, subtotal_minor, total_minor, updated_at)
       VALUES ($1, $2, $3, $4, '2026-06-01', '2026-06-30', 'EGP', $5, $5, now()) RETURNING id`,
        [kit.id, of.id, kit.branch, cycle ?? `20${10 + made}-06`, minor],
      );
      await kf.sql(
        `INSERT INTO invoice_lines (tenant_id, invoice_id, position, type, description_ar,
                                  description_en, amount_minor, snapshot, updated_at)
       VALUES ($1, $2, 1, 'TUITION', 'x', 'x', $3, '{}', now())`,
        [kit.id, row.id, minor],
      );
      await kf.sql(
        `UPDATE invoices SET status = 'ISSUED', number = 'INV-' || $2::int, sequence = $2::int,
              issued_at = now() - greatest(30, -$4::int) * interval '1 day', issued_by = $3, due_date = current_date + $4::int
        WHERE id = $1`,
        [row.id, made, owner.user.id, due],
      );
      return row.id;
    };
    const pay = (minor, more = {}, headers = key(), person = accountant) =>
      person.post(
        '/payments',
        {
          guardian_id: guardian.id,
          amount_minor: minor,
          currency: 'EGP',
          method: 'CASH',
          received_at: new Date().toISOString(),
          ...more,
        },
        undefined,
        headers,
      );
    const balance = async (person = accountant) =>
      ok(await person.get(`/guardians/${guardian.id}/balance`));
    const open = async () => (await balance()).open_invoices.map((it) => [it.id, it.balance_minor]);
    const reverse = (payment, headers = key(), person = accountant) =>
      person.post(
        `/payments/${payment.id}/reverse`,
        { reason: 'wrong family' },
        undefined,
        headers,
      );
    const applyCredit = (body = {}) =>
      accountant.post(`/guardians/${guardian.id}/apply-credit`, body, undefined, key());
    const note = (invoiceId, minor, more = {}) =>
      accountant.post(
        '/credit-notes',
        { invoice_id: invoiceId, amount_minor: minor, reason: 'two weeks closed', ...more },
        undefined,
        key(),
      );
    return {
      ...kit,
      owner,
      accountant,
      child,
      guardian,
      invoice,
      pay,
      balance,
      open,
      reverse,
      applyCredit,
      note,
    };
  }

  /** The sums that must hold whatever happened. */
  async function reconcile(kit) {
    const [sums] = await kf.sql(
      `SELECT (SELECT coalesce(sum(amount_minor), 0) FROM payments WHERE tenant_id = $1)::int AS paid,
            (SELECT coalesce(sum(amount_minor), 0) FROM payment_allocations
              WHERE tenant_id = $1)::int AS used,
            (SELECT coalesce(sum(total_minor), 0) FROM invoices
              WHERE tenant_id = $1 AND status <> 'DRAFT')::int AS asked,
            (SELECT coalesce(sum(amount_minor), 0) FROM credit_notes
              WHERE tenant_id = $1 AND status = 'APPROVED')::int AS credited,
            (SELECT count(*) FROM invoices
              WHERE tenant_id = $1 AND (balance_minor < 0
                 OR balance_minor <> total_minor - paid_minor - credited_minor))::int AS wrong`,
      [kit.id],
    );
    const now = await kit.balance();
    assert.equal(sums.wrong, 0);
    assert.equal(now.credit_minor, sums.paid - sums.used, 'credit');
    assert.equal(now.owed_minor, sums.asked - sums.used - sums.credited, 'owed');
    const { balance_minor: left, owed_minor: owed, credit_minor: credit } = now;
    assert.equal(left, owed - credit);
    return now;
  }

  return { family, reconcile };
}
