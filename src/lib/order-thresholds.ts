import { inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan WF-6-8 (Website-First p.7, Dec 3, 2026): two money rules, each behind its own Owner switch (default Off = as
 * today), with the amounts set by the Owner in dollars:
 * - free delivery when the rentals come to at least an amount (freeDeliveryOverOn, freeDeliveryOverDollars), applied in
 *   the one delivery price every channel uses (src/lib/delivery-flat.ts), so the phone, the payment link and New Booking
 *   always match;
 * - a minimum order (minOrderOn, minOrderDollars) on New Booking: staff are told the rentals are under it and the order
 *   is not booked. The phone line and the website are not changed by it (they would need words Abraham approves).
 */
type Exec = Pick<typeof db, "select">;

/** Dollars typed by the Owner ("150", "$150.50") in cents, or null when empty or not an amount. */
export function dollarsToCents(raw: unknown): number | null {
  const t = String(raw ?? "").trim().replace(/^\$/, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

/** The rentals' price (catalog prices times quantities). */
export async function rentalsCents(lines: { productId: number; qty: number }[], exec: Exec = db): Promise<number> {
  const ids = [...new Set(lines.filter((l) => l.qty > 0).map((l) => l.productId))];
  if (!ids.length) return 0;
  const rows = await exec.select({ id: schema.products.id, price: schema.products.priceCents }).from(schema.products).where(inArray(schema.products.id, ids));
  const price = new Map(rows.map((r) => [r.id, r.price]));
  return lines.reduce((n, l) => n + (l.qty > 0 ? (price.get(l.productId) ?? 0) * l.qty : 0), 0);
}

/** The free-delivery amount while the switch is on, else null. */
export function freeDeliveryOver(s: Record<string, unknown>): number | null {
  if (s.freeDeliveryOverOn !== true) return null;
  const c = dollarsToCents(s.freeDeliveryOverDollars);
  return c && c > 0 ? c : null;
}

/** Staff words when New Booking's rentals are under the minimum (switch on), else null. */
export function minOrderProblem(s: Record<string, unknown>, itemsCents: number, ctx: { address?: string | null; totalCents?: number | null } = {}): string | null {
  if (s.minOrderOn !== true) return null;
  const area = minOrderForArea(s, ctx.address);
  const min = area ? area.cents : dollarsToCents(s.minOrderDollars);
  const onTotal = minOrderOnTotal(s) && typeof ctx.totalCents === "number";
  const measured = onTotal ? (ctx.totalCents as number) : itemsCents;
  if (!min || measured >= min) return null;
  const money = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
  return `Not booked. The ${onTotal ? "total comes" : "rentals come"} to ${money(measured)}; the minimum order${area ? ` for ${area.label}` : ""} is ${money(min)}.`;
}

/**
 * Main proof 3 (checklist A163; setting minOrderMeasure, "rentals" by default = today): what the minimum is measured
 * on: the rentals (item prices) or the booking's whole total (with delivery and tax).
 */
export const minOrderOnTotal = (s: Record<string, unknown>) => s.minOrderMeasure === "total";

/**
 * Main proof 3 (checklist A162; setting minOrderByArea, empty by default = today: one minimum everywhere): a higher or
 * lower minimum for a ZIP or a town, one a line, the first that fits wins:
 *   ZIP 10950: $300
 *   Town Monroe: $250
 */
export function parseMinOrderAreas(raw: unknown): { rules: { type: "zip" | "town"; match: string; cents: number; label: string }[]; problem: string | null } {
  const rules: { type: "zip" | "town"; match: string; cents: number; label: string }[] = [];
  const ls = String(raw ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  for (const [i, l] of ls.entries()) {
    const m = /^(zip|town)\s+(.+?)\s*:\s*(.+)$/i.exec(l);
    const cents = m ? dollarsToCents(m[3]) : null;
    if (!m || cents === null || /[<>]/.test(l)) return { rules, problem: `Line ${i + 1}: write ZIP or Town, the ZIP or town, a colon and the minimum, for example ZIP 10950: $300.` };
    const type = m[1].toLowerCase() as "zip" | "town";
    if (type === "zip" && !/^\d{5}$/.test(m[2])) return { rules, problem: `Line ${i + 1}: a ZIP has exactly 5 digits.` };
    rules.push({ type, match: m[2], cents, label: type === "zip" ? `ZIP ${m[2]}` : m[2] });
  }
  return { rules, problem: null };
}
export const checkMinOrderAreas = (v: string): string | null => parseMinOrderAreas(v).problem;

/** The area minimum that fits this address (null = none: the one minimum applies). */
export function minOrderForArea(s: Record<string, unknown>, address: string | null | undefined): { cents: number; label: string } | null {
  if (!address?.trim()) return null;
  const zip = /\b(\d{5})(?:-\d{4})?\s*(?:,?\s*(?:usa|us|united states))?\s*$/i.exec(address.trim())?.[1] ?? null;
  const norm = (x: string) => ` ${x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  for (const r of parseMinOrderAreas(s.minOrderByArea).rules) {
    if (r.type === "zip" ? zip === r.match : norm(address).includes(norm(r.match))) return { cents: r.cents, label: r.label };
  }
  return null;
}
