/** KF-S6-BILL-001 AC3. A line is flagged exactly when it says so. */
interface Line {
  readonly amount_minor: number;
  readonly paidMinor?: number;
}
declare const line: Line;
declare const rows: Line[];
let total_minor = 0;

export const half = line.amount_minor / 2; // wrong
export const both = 1 + line.amount_minor; // wrong
export const maybe = (line.paidMinor ?? 0) * 3; // wrong
export const sure = line.paidMinor! - 1; // wrong
export const named = line['amount_minor'] % 7; // wrong
export const negative = -line.amount_minor; // wrong
export const rounded = Math.round(line.amount_minor); // wrong
export const converted = Number(line.amount_minor); // wrong
export const reduced = rows.reduce((sum, { amount_minor }) => sum + amount_minor, 0); // wrong
total_minor += 5; // wrong
total_minor++; // wrong

export const isOpen = line.amount_minor > 0;
export const same = line.amount_minor === total_minor;
export const minority = rows.length + 1;
export const minorCount = 2;
export const next = minorCount + 1;
