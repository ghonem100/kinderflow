/** The file of an export (KF-S4-RPT-005): UTF-8 with a mark, so that Excel reads Arabic. */
const BYTE_ORDER_MARK = '\uFEFF';

/** Excel would run a text that starts like a formula. The apostrophe makes it a text. */
function cell(value: string | null): string {
  const text = value ?? '';
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export const csvOf = (
  head: readonly string[],
  rows: readonly (readonly (string | null)[])[],
): Buffer =>
  Buffer.from(
    BYTE_ORDER_MARK + [head, ...rows].map((row) => row.map(cell).join(',') + '\r\n').join(''),
  );
