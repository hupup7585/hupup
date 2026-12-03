import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * Main proof CR-B47 (Complete Rental p7 §5.3: "Quote Sent: optional temporary quote hold only if owner enables it")
 * and the difference D-1 with Website-First p6 §4.4 (quote drafts don't block stock "unless a temporary hold is
 * explicitly created"). The documents disagree on who decides, so every option is built behind one Owner choice,
 * quoteHoldMode, set to today:
 *  - never (the starting value, today): a quote never holds stock; holdForQuote is refused.
 *  - staff_explicit (Website-First): any staff member who can make quotes presses Hold on one quote, with an end time.
 *  - owner_only (Complete Rental): only the Owner can put a quote's items on hold.
 * A quote hold is an ordinary staff hold (ON_HOLD with an end): it is made through the same locked booking step, so it
 * never takes a unit someone else has, it ends by itself at its end time (the existing staff hold job), and it can be
 * released early. One active hold per quote. Charges nothing, sends nothing. Logged.
 */
export const QUOTE_HOLD_MODES = ["never", "staff_explicit", "owner_only"] as const;
export type QuoteHoldMode = (typeof QUOTE_HOLD_MODES)[number];

export function quoteHoldMode(s: Record<string, unknown>): QuoteHoldMode {
  const m = String(s.quoteHoldMode ?? "never");
  return (QUOTE_HOLD_MODES as readonly string[]).includes(m) ? (m as QuoteHoldMode) : "never";
}

/** The active hold of a quote, if any (an ON_HOLD order still running that came from it). */
export async function activeQuoteHold(quoteId: number): Promise<number | null> {
  const r = await db.execute(sql`SELECT id FROM orders WHERE event_details->>'quoteHoldFor' = ${String(quoteId)} AND status = 'ON_HOLD' AND hold_expires_at > now() ORDER BY id DESC LIMIT 1`);
  const row = r.rows[0] as { id: number } | undefined;
  return row ? Number(row.id) : null;
}

export async function holdForQuote(quoteId: number, end: Date, by: { userId: number | null; role: string }): Promise<{ ok: boolean; message: string; orderId?: number }> {
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const mode = quoteHoldMode(s);
  if (mode === "never") return { ok: false, message: "Quotes don't hold stock. The Owner can change this in Settings (Quote Holds)." };
  if (mode === "owner_only" && by.role !== "owner") return { ok: false, message: "Only the Owner can put a quote's items on hold." };
  const now = new Date();
  if (!(end instanceof Date) || Number.isNaN(end.getTime()) || end <= now) return { ok: false, message: "The end of the hold must be later than now." };
  const { maxHoldDays } = await import("@/lib/staff-hold");
  if (end.getTime() > now.getTime() + (await maxHoldDays()) * 86_400_000) return { ok: false, message: `A hold can be at most ${await maxHoldDays()} days.` };
  const [v] = await db.select().from(schema.posQuoteVersions).where(eq(schema.posQuoteVersions.quoteId, quoteId)).orderBy(desc(schema.posQuoteVersions.version)).limit(1);
  if (!v) return { ok: false, message: "That quote is not on the list." };
  const already = await activeQuoteHold(quoteId);
  if (already) return { ok: false, message: `This quote's items are already on hold (order ${already}).`, orderId: already };
  const form = v.form as { items?: Record<string, number>; name?: string; phone?: string; address?: string; thuSun?: boolean };
  const items = Object.entries(form.items ?? {}).map(([id, qty]) => ({ productId: Number(id), qty: Number(qty) })).filter((i) => i.productId > 0 && i.qty > 0);
  if (!items.length) return { ok: false, message: "This quote has no items to hold." };
  const { createOrderWithItems } = await import("@/lib/services/orders");
  const r = await createOrderWithItems({ items, eventDate: v.eventDate, channel: "POS", status: "ON_HOLD", holdExpiresAt: end, customer: { name: v.customerName, phone: v.customerPhone }, deliveryAddress: form.address || null, notes: `Hold for quote ${quoteId} (version ${v.version})` });
  if (!r.ok) return { ok: false, message: r.reason === "unavailable" ? (r.message ?? "Some of these items are no longer free on that day, so nothing was held.") : "Nothing was held. Check the items and the date." };
  await db.update(schema.orders).set({ eventDetails: { quoteHoldFor: String(quoteId) } }).where(and(eq(schema.orders.id, r.orderId)));
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "pos.quote_hold", entityType: "pos_quote", entityId: String(quoteId), after: { orderId: r.orderId, version: v.version, holdUntil: end.toISOString(), mode } });
  return { ok: true, message: "The quote's items are on hold until the end time; then they are free again by themselves.", orderId: r.orderId };
}
