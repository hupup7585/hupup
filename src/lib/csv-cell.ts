/**
 * One CSV cell for Admin downloads (deep check A16, Nov 27, 2026): a value that a spreadsheet would run as a formula
 * (starting with = + - @, a tab or a carriage return) gets an apostrophe in front; plain numbers, negative ones too,
 * stay numbers. Quotes are doubled.
 */
export function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  return `"${csvSafe(s).replace(/"/g, '""')}"`;
}

/** The formula guard alone (deep check Nov 29 U15: shared with the Directory list download). */
export function csvSafe(s: string): string {
  return /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
}
