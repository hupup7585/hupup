import { ORDER_STATUSES } from "@/lib/db/schema";
import { isValidISO } from "@/lib/dates";

/**
 * Extra check HD8 (Nov 27, 2026): Orders and report filters from the address bar. A status that isn't one of ours, or a
 * date that isn't a real date, is ignored (the page used to crash with a database error).
 */
export function cleanFilters<T extends { status?: string; from?: string; to?: string }>(f: T): T {
  const out = { ...f };
  // Card statuses (Dec 2, 2026): CARD_APPROVED, CARD_DECLINED and ORDER_CONFIRMED can be chosen too
  if (out.status && out.status !== "OPEN" && out.status !== "ALL" && !(ORDER_STATUSES as readonly string[]).includes(out.status) && !["CARD_APPROVED", "CARD_DECLINED", "ORDER_CONFIRMED"].includes(out.status)) delete out.status;
  if (out.from && !isValidISO(out.from)) delete out.from;
  if (out.to && !isValidISO(out.to)) delete out.to;
  return out;
}

/** Extra check HD9: "contains" search text for ILIKE, with %, _ and \ taken as the characters themselves. */
export function likeContains(q: string): string {
  return `%${likeEscape(q.trim())}%`;
}

/**
 * Admin bug 1 (Dec 1, 2026): the escaping on its own, for searches that build their own pattern (a "starts with"
 * search, or text that is already trimmed). Every Admin search uses this or likeContains.
 */
export function likeEscape(q: string): string {
  return q.replace(/[\\%_]/g, (m) => `\\${m}`);
}

/**
 * Deep check 03:00 T23 (Nov 29, 2026): an address-bar value given twice (`?invoice=a&invoice=b`) reaches a page as a
 * list, and a page that called `.trim()` on it failed with a 500. Every public page takes the first value only.
 */
export function firstParams(sp: Record<string, string | string[] | undefined>): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
}
