/**
 * UXD-01, DISC-007: time runs from left to right on every chart, in Arabic too.
 * This is the documented recommendation; the founder has not confirmed it. Bars
 * that show an amount and no time start at the reading side, as progress bars do.
 */
export const TIME_AXIS: 'ltr' | 'rtl' = 'ltr';

export interface Scale {
  readonly min: number;
  readonly max: number;
  readonly ticks: readonly number[];
}

/** Shares are read against the whole, so their axis is the same on every chart. */
export const shareScale = (values: readonly (number | null)[]): Scale => {
  const most = Math.max(10_000, ...values.map((value) => value ?? 0));
  return most === 10_000
    ? { min: 0, max: 10_000, ticks: [0, 2_500, 5_000, 7_500, 10_000] }
    : amountScale(values);
};

/** Round steps from zero, about four of them. Zero is always there. */
export function amountScale(values: readonly (number | null)[]): Scale {
  const known = values.filter((value) => value !== null);
  const [low, high] = [Math.min(0, ...known), Math.max(0, ...known)];
  const rough = (high - low || 1) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].find((unit) => unit * power >= rough) ?? 10) * power;
  const [first, last] = [Math.floor(low / step), Math.max(1, Math.ceil(high / step))];
  const ticks = Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step);
  return { min: first * step, max: last * step, ticks };
}

/** Where a value stands, in hundredths of the plot from the bottom. */
export const heightOf = (value: number, { min, max }: Scale): number =>
  ((value - min) / (max - min)) * 100;

/** Where an entry stands, in hundredths of the plot from the start of the axis. */
export const placeOf = (index: number, count: number): number =>
  count < 2 ? 50 : (index / (count - 1)) * 100;

/** Which entries get a label under the axis, so that they do not run into each other. */
export function labelled(count: number, room = 6): number[] {
  if (count <= room) return Array.from({ length: count }, (_, index) => index);
  const step = Math.ceil((count - 1) / (room - 1));
  return Array.from({ length: Math.floor((count - 1) / step) + 1 }, (_, index) => index * step);
}

/** An SVG path that breaks where there is no figure. A figure alone between two breaks is a dot. */
export function pathOf(values: readonly (number | null)[], scale: Scale): string {
  let path = '';
  let open = false;
  values.forEach((value, index) => {
    if (value === null) {
      open = false;
      return;
    }
    const point = `${placeOf(index, values.length).toFixed(2)} ${(100 - heightOf(value, scale)).toFixed(2)}`;
    path += open ? `L${point}` : `M${point}`;
    if (!open && (values[index + 1] ?? null) === null) path += `L${point}`;
    open = true;
  });
  return path;
}
