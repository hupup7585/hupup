/**
 * The Orders CSV columns (settings plan, step 4: "the CSV columns, switch per column"). Every column is on unless the
 * Owner switched it off on the Orders page (the setting ordersCsvColumnsOff holds the names of the columns that are
 * off, one per line). The Order column is always on, so every row can be matched to its order.
 */
export const ORDERS_CSV_COLUMNS = ["Order", "Status", "Channel", "Event date", "Pickup date", "Customer", "Phone", "Address", "Items", "Total", "Paid", "Payment", "Payment date and time", "Card last 4", "Payment ID (Stripe or Sola)", "Refund", "Refunded", "Notes"] as const;
export const ALWAYS_ON = "Order";

/** The names of the switched-off columns, from the setting's text (unknown names and the Order column are ignored). */
export function csvColumnsOff(value: unknown): Set<string> {
  const names = String(value ?? "").split("\n").map((s) => s.trim());
  return new Set(names.filter((n) => n !== ALWAYS_ON && (ORDERS_CSV_COLUMNS as readonly string[]).includes(n)));
}

/** Keeps only the columns that are on, in the same order, for the header and for each row. */
export function keepOnColumns<T>(cells: T[], off: Set<string>): T[] {
  return cells.filter((_, i) => !off.has(ORDERS_CSV_COLUMNS[i]));
}
