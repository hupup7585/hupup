import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * Main proof CR-B51 (Complete Rental p8 §6.1: "free pull-sheet-only items"; checklist A303 "items listed on pull sheet
 * but not charged"). Staff list extra things that go out with an order but are not rentals and are never charged (an
 * extension cord, a cooler, a tarp): one per line, "Extension cord x2". Saved in the order's event details (staff
 * only), in the Activity log; they show on the day's packing list on Deliveries, never on a bill, a price or a
 * customer message. Owner switch pullSheetItemsOn, Off to start: nothing saved or shown (today).
 */
export type PullSheetItem = { name: string; qty: number };
export const MAX_PULL_SHEET_ITEMS = 20;

export function pullSheetItemsOn(s: Record<string, unknown>): boolean {
  return s.pullSheetItemsOn === true || s.pullSheetItemsOn === "true";
}

/** Staff lines ("Extension cord x2", "Tarp") into items; the problem names the line. */
export function parsePullSheetItems(raw: string): { items: PullSheetItem[]; problem: string | null } {
  const items: PullSheetItem[] = [];
  const lines = String(raw ?? "").replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (lines.length > MAX_PULL_SHEET_ITEMS) return { items, problem: `At most ${MAX_PULL_SHEET_ITEMS} lines.` };
  for (const [i, l] of lines.entries()) {
    const m = /^(.+?)(?:\s*[x×]\s*(\d{1,3}))?$/i.exec(l);
    const name = (m?.[1] ?? "").trim().slice(0, 80);
    const qty = m?.[2] ? Number(m[2]) : 1;
    if (!name || /[<>]/.test(name)) return { items, problem: `Line ${i + 1}: plain words, then x and how many if more than one (for example Extension cord x2).` };
    if (qty < 1) return { items, problem: `Line ${i + 1}: how many must be at least 1.` };
    items.push({ name, qty });
  }
  return { items, problem: null };
}

/** The extras saved on an order (none when absent or unreadable). */
export function pullSheetItemsOf(eventDetails: unknown): PullSheetItem[] {
  const d = eventDetails && typeof eventDetails === "object" ? (eventDetails as Record<string, unknown>) : {};
  const v = d.pullSheetItems;
  const arr = Array.isArray(v) ? v : typeof v === "string" ? (() => { try { return JSON.parse(v) as unknown; } catch { return []; } })() : [];
  return (Array.isArray(arr) ? arr : []).filter((x): x is PullSheetItem => Boolean(x && typeof x === "object" && typeof (x as PullSheetItem).name === "string" && Number.isInteger((x as PullSheetItem).qty)));
}

/** Lines for the packing list (packingTotals takes them with the order's own items); none while the switch is Off. */
export function pullSheetPackLines(stops: { o: { id: number; eventDetails?: unknown } }[], s: Record<string, unknown>): { orderId: number; qty: number; name: string }[] {
  if (!pullSheetItemsOn(s)) return [];
  const seen = new Set<number>();
  const out: { orderId: number; qty: number; name: string }[] = [];
  for (const { o } of stops) {
    if (seen.has(o.id)) continue;
    seen.add(o.id);
    for (const it of pullSheetItemsOf(o.eventDetails)) out.push({ orderId: o.id, qty: it.qty, name: `${it.name} (not charged)` });
  }
  return out;
}

export async function setPullSheetItems(orderId: number, raw: string, userId: number | null): Promise<{ ok: boolean; message: string }> {
  const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  if (!pullSheetItemsOn(s)) return { ok: false, message: "Pull sheet extras are off. The Owner turns them on in Settings." };
  const p = parsePullSheetItems(raw);
  if (p.problem) return { ok: false, message: p.problem };
  const [o] = await db.select({ d: schema.orders.eventDetails }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  const before = pullSheetItemsOf(o.d);
  const next = { ...((o.d ?? {}) as Record<string, unknown>) };
  if (p.items.length) next.pullSheetItems = p.items;
  else delete next.pullSheetItems;
  await db.update(schema.orders).set({ eventDetails: next as Record<string, string> }).where(eq(schema.orders.id, orderId));
  await db.insert(schema.auditLog).values({ userId, action: "order.pull_sheet_items", entityType: "order", entityId: String(orderId), before: { items: before }, after: { items: p.items } });
  return { ok: true, message: p.items.length ? "Saved. They show on the packing list and are never charged." : "Removed." };
}
