/** The order number customers hear on the phone and see in Admin, texts, emails and receipts (one place, no database). */
export function orderNumber(id: number): string {
  return String(1000 + id);
}

/**
 * Deep check A-25 / AD-02 (Abraham, Dec 2, 2026, 8:40 PM ET): where the order number prefix shows. "none" (default) =
 * nowhere, as today; "admin" = before the number on Admin's order page and Orders list only. Customers (phone, texts,
 * emails, receipts) keep the plain number until Abraham approves how they see it. The number itself never changes, so
 * search, payment links and Sola references stay matched.
 */
export function adminOrderNumber(id: number, st: Record<string, unknown> | null | undefined): string {
  const show = String(st?.orderPrefixShow ?? "none");
  const prefix = String(st?.orderNumberPrefix ?? "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 6);
  return show === "admin" && prefix ? `${prefix}${orderNumber(id)}` : orderNumber(id);
}
