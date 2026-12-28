/** Color math for the token build and its contrast tests. No dependencies. */

export type Rgb = readonly [number, number, number];

export function hexToRgb(hex: string): Rgb {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) throw new Error(`tokens: "${hex}" is not a six-digit hex color`);
  const [, r = '', g = '', b = ''] = match;
  return [parseInt(r, 16), parseInt(g, 16), parseInt(b, 16)];
}

const toLinear = (channel: number): number => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** sRGB hex to `L C H` components (Björn Ottosson's OKLab matrices). */
export function hexToOklch(hex: string): string {
  const [r, g, b] = hexToRgb(hex).map(toLinear) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const chroma = Math.hypot(a, bb);
  // Hue is meaningless on a gray; emit 0 rather than floating-point noise.
  const hue = chroma < 0.0002 ? 0 : ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360;
  const round = (value: number, digits: number) => Number(value.toFixed(digits));
  return `${round(lightness, 5)} ${round(chroma, 5)} ${round(hue, 3)}`;
}

/** Composites a translucent foreground over an opaque background. */
export function composite(foreground: Rgb, alpha: number, background: Rgb): Rgb {
  const mix = (index: 0 | 1 | 2) => foreground[index] * alpha + background[index] * (1 - alpha);
  return [mix(0), mix(1), mix(2)];
}

const luminance = ([r, g, b]: Rgb): number =>
  0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);

/** WCAG 2.1 contrast ratio. */
export function contrast(a: Rgb, b: Rgb): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}
