/**
 * Money (KF-S6-BILL-001; Domain Model Part 1.4). An integer count of the minor unit of a
 * currency: piastres for EGP. There is no division that returns a fraction and no
 * constructor that takes one, so a float cannot become an amount.
 *
 * ROUNDING. One rule, `allocate`, and everything else is made of it. Each part gets its
 * exact share rounded down, and the units that are left go one each to the parts that lost
 * the most. A tie goes to the part named first. So the parts always sum to the whole, and
 * `share` (a percentage, 21 of 30 days) rounds half up: the part asked for is named first.
 * A negative amount is the mirror image of the positive one.
 */

/** Decimal places of the minor unit, for the currencies of the launch markets (BRD §2). */
export const CURRENCY_DIGITS = Object.freeze({
  EGP: 2,
  SAR: 2,
  AED: 2,
  QAR: 2,
  KWD: 3,
  BHD: 3,
  OMR: 3,
});
export type Currency = keyof typeof CURRENCY_DIGITS;

export const isCurrency = (code: string): code is Currency => Object.hasOwn(CURRENCY_DIGITS, code);

/** 100% in basis points: percentages are integers too. */
export const WHOLE_BP = 10_000;

/** The API's shape of an amount. */
export interface MoneyJson {
  readonly amount_minor: number;
  readonly currency: Currency;
}

export class MoneyError extends RangeError {
  override readonly name = 'MoneyError';
}

export class Money {
  private constructor(
    readonly minor: number,
    readonly currency: Currency,
  ) {
    Object.freeze(this);
  }

  static of(minor: number, currency: Currency): Money {
    if (!Number.isSafeInteger(minor))
      throw new MoneyError(`an amount is an integer of minor units, got ${minor}`);
    if (!isCurrency(currency)) throw new MoneyError(`unknown currency ${String(currency)}`);
    // -0 is an integer too, and not the same as 0 to an equality check.
    return new Money(minor === 0 ? 0 : minor, currency);
  }

  static zero(currency: Currency): Money {
    return Money.of(0, currency);
  }

  static sum(amounts: Iterable<Money>, currency: Currency): Money {
    let total = Money.zero(currency);
    for (const amount of amounts) total = total.plus(amount);
    return total;
  }

  plus(other: Money): Money {
    return Money.of(this.minor + this.same(other).minor, this.currency);
  }

  minus(other: Money): Money {
    return Money.of(this.minor - this.same(other).minor, this.currency);
  }

  negated(): Money {
    return Money.of(-this.minor, this.currency);
  }

  /** So many of the same. A part of an amount is `share`. */
  times(count: number): Money {
    requireCount(count, 'a multiplier');
    return Money.of(this.minor * count, this.currency);
  }

  /** `part` out of `whole`, both integers: 21 of 30 days, 1500 of 10000 basis points. */
  share(part: number, whole: number): Money {
    requireCount(part, 'a part');
    requireCount(whole, 'a whole');
    if (part > whole) throw new MoneyError(`${part} is more than ${whole}`);
    return this.allocate([part, whole - part])[0]!;
  }

  /** Splits by integer weights. The parts always sum to this amount. */
  allocate(weights: readonly number[]): Money[] {
    for (const weight of weights) requireCount(weight, 'a weight');
    // BigInt, because amount times weight can leave the safe integers.
    const total = weights.reduce((sum, weight) => sum + BigInt(weight), 0n);
    if (total === 0n) throw new MoneyError('the weights are all zero');
    const amount = BigInt(Math.abs(this.minor));
    const parts = weights.map((weight, index) => {
      const exact = amount * BigInt(weight);
      return { index, floor: exact / total, lost: exact % total };
    });
    let left = amount - parts.reduce((sum, { floor }) => sum + floor, 0n);
    const result = parts.map(({ floor }) => floor);
    const byLoss = [...parts].sort((a, b) =>
      a.lost === b.lost ? a.index - b.index : a.lost > b.lost ? -1 : 1,
    );
    for (const { index } of byLoss) {
      if (left === 0n) break;
      result[index]! += 1n;
      left -= 1n;
    }
    const sign = this.minor < 0 ? -1 : 1;
    return result.map((part) => Money.of(sign * Number(part), this.currency));
  }

  /** Negative, zero or positive, as a sort wants it. */
  compare(other: Money): number {
    return this.minor - this.same(other).minor;
  }

  equals(other: Money): boolean {
    return this.currency === other.currency && this.minor === other.minor;
  }

  atMost(limit: Money): Money {
    return this.compare(limit) > 0 ? limit : this;
  }

  atLeast(limit: Money): Money {
    return this.compare(limit) < 0 ? limit : this;
  }

  get isZero(): boolean {
    return this.minor === 0;
  }

  get isPositive(): boolean {
    return this.minor > 0;
  }

  get isNegative(): boolean {
    return this.minor < 0;
  }

  /** For `formatMoney` of `@kf/i18n` and for the API. */
  toJSON(): MoneyJson {
    return { amount_minor: this.minor, currency: this.currency };
  }

  /** A template or a `+` would lose the currency, so neither works. */
  [Symbol.toPrimitive](): never {
    throw new MoneyError('Money is not a number or a text: use its methods, or formatMoney');
  }

  private same(other: Money): Money {
    if (other.currency !== this.currency)
      throw new MoneyError(`cannot mix ${this.currency} and ${other.currency}`);
    return other;
  }
}

function requireCount(value: number, what: string): void {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new MoneyError(`${what} is an integer from zero, got ${value}`);
}

/**
 * What an amount pays of a list of balances, first to last: the order in which payments
 * settle invoices (BR-09). What is `left` becomes credit.
 */
export function settleInOrder(
  amount: Money,
  balances: readonly Money[],
): { readonly parts: Money[]; readonly left: Money } {
  if (amount.isNegative || balances.some((balance) => balance.isNegative))
    throw new MoneyError('only amounts from zero are settled');
  let left = amount;
  const parts = balances.map((balance) => {
    const part = left.atMost(balance);
    left = left.minus(part);
    return part;
  });
  return { parts, left };
}

const ARABIC_DIGIT = /[\u0660-\u0669\u06F0-\u06F9]/g;

/**
 * What a person typed, or null if it is no amount: `1500`, `1,500.50`, `١٥٠٠٫٥`. A comma or
 * `٬` groups by three, and a point or `٫` starts the fraction. More decimals than the
 * currency has are refused and never rounded.
 */
export function parseMoney(text: string, currency: Currency): Money | null {
  const plain = text
    .trim()
    .replace(ARABIC_DIGIT, (digit) => String(digit.charCodeAt(0) & 0xf))
    .replaceAll('\u066C', ',')
    .replaceAll('\u066B', '.');
  const match = /^([0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.([0-9]+))?$/.exec(plain);
  const digits = CURRENCY_DIGITS[currency];
  const fraction = match?.[2] ?? '';
  if (!match || fraction.length > digits) return null;
  const minor = Number(match[1]!.replaceAll(',', '') + fraction.padEnd(digits, '0'));
  return Number.isSafeInteger(minor) ? Money.of(minor, currency) : null;
}
