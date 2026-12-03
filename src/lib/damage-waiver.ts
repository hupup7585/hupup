/**
 * A848 (msg-other, Dec 3, 2026): an optional damage waiver ("customer insurance") a customer could add to an order:
 * a percent of the rental subtotal that covers accidental damage up to a set amount. This is money, so it waits for
 * the Owner's yes: built here only as the rules and the amount, behind damageWaiverOn (Off by default), and NOT
 * connected to prices, checkout, invoices or payments. Nothing a customer sees changes. The switch and percent are
 * shared with Main row 24 (src/lib/rule-types/damage-waiver.ts, the order line); this adds the cover limit and words. The words stay a draft.
 * Connecting it (a tick box at checkout, a line on the invoice, tax on it or not) is a later step after the Owner's
 * yes and his choice of percent, cover limit and words.
 */
import { waiverPercent } from "@/lib/rule-types/damage-waiver";

export type WaiverRules = { on: boolean; percent: number | null; coverCents: number | null; wordsApproved: boolean };

const num = (v: unknown, lo: number, hi: number) => {
  const s = String(v ?? "").trim().replace(/^\$/, "").replace(/%$/, "");
  if (!s || !/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return n >= lo && n <= hi ? n : null;
};

export function waiverRules(st: Record<string, unknown>): WaiverRules {
  const cover = num(st.damageWaiverCoverDollars, 1, 100000);
  return { on: st.damageWaiverOn === true, percent: waiverPercent(String(st.damageWaiverPercent ?? "")), coverCents: cover === null ? null : Math.round(cover * 100), wordsApproved: st.damageWaiverWordsApproved === true && Boolean(String(st.damageWaiverWordsDraft ?? "").trim()) };
}

/** True only when everything the Owner must decide is set: switch on, a percent, a cover limit and approved words. */
export const waiverReady = (r: WaiverRules) => r.on && r.percent !== null && r.coverCents !== null && r.wordsApproved;

/** The waiver amount in cents for a rental subtotal (0 while not ready). Rounded to the cent. */
export function waiverCents(subtotalCents: number, r: WaiverRules): number {
  if (!waiverReady(r) || !Number.isFinite(subtotalCents) || subtotalCents <= 0) return 0;
  return Math.round((subtotalCents * r.percent!) / 100);
}
