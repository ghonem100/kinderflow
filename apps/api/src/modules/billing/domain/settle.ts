/**
 * How a payment and credit are spread over invoices (KF-S6-PAY-001, -003; BR-09). Pure: the
 * callers hold the locks, and the database checks every sum again.
 */
import { Money, settleInOrder, type Currency } from '@kf/shared';

export interface Debt {
  readonly invoiceId: string;
  readonly balance: Money;
}
export interface Part {
  readonly invoiceId: string;
  readonly amount: Money;
}
/** A payment that has something left. */
export interface Source {
  readonly paymentId: string;
  readonly left: Money;
}
export interface Allocation extends Part {
  readonly paymentId: string;
}

/** The first debt first. What no debt takes is not in the answer. */
export function inTurn(amount: Money, debts: readonly Debt[]): Part[] {
  const { parts } = settleInOrder(
    amount,
    debts.map(({ balance }) => balance),
  );
  return debts
    .map(({ invoiceId }, index) => ({ invoiceId, amount: parts[index]! }))
    .filter(({ amount: part }) => part.isPositive);
}

/** Pays these parts from these payments, the first payment first. */
export function drawFrom(sources: readonly Source[], parts: readonly Part[]): Allocation[] {
  const left = sources.map((source) => ({ ...source }));
  return parts.flatMap(({ invoiceId, amount }) => {
    const taken: Allocation[] = [];
    let missing = amount;
    for (const source of left) {
      const part = missing.atMost(source.left);
      if (!part.isPositive) continue;
      source.left = source.left.minus(part);
      missing = missing.minus(part);
      taken.push({ paymentId: source.paymentId, invoiceId, amount: part });
    }
    if (missing.isPositive) throw new RangeError('the payments do not cover the parts');
    return taken;
  });
}

/**
 * What to take back from an invoice, the last payment first, so that no more than `allowed`
 * stays on it. `covered` is in the order in which it was paid.
 */
export function release(covered: readonly Source[], allowed: Money): Source[] {
  const total = sumOf(
    covered.map(({ left }) => left),
    allowed.currency,
  );
  let excess = total.minus(allowed);
  return [...covered].reverse().flatMap(({ paymentId, left }) => {
    if (!excess.isPositive) return [];
    const part = excess.atMost(left);
    excess = excess.minus(part);
    return part.isPositive ? [{ paymentId, left: part }] : [];
  });
}

export const sumOf = (amounts: readonly Money[], currency: Currency): Money =>
  Money.sum(amounts, currency);
