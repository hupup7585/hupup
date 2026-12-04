import { and, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { toE164 } from "@/lib/phone";
import { isValidISO, todayISO } from "@/lib/dates";
import { pickupDateFor } from "@/lib/availability";
import { checkEventDate } from "@/lib/jewish-calendar";
import { staffMutze } from "@/lib/staff-mutze";
import { dualDate } from "@/lib/dual-date";
import { orderNumber } from "@/lib/order-number";

/*
 * CR-17 (spec 18 §19, checklist 333, 836, 847): orders taken on paper while the system was down are pasted in, one per
 * line, and booked through the same path as Admin New Booking (createOrderWithItems: the stock locks, stock groups,
 * laser pools, blocks and spare units), so nothing is ever double-booked. First a dry run (nothing saved), then
 * Confirm books the "would book" lines. No payment is taken and nothing is sent to the customer. Owner only, behind
 * the switch outageImportOn (default Off: the page and the action are not there, as today). Staff-only wording.
 */

/** The mark on every imported order's note and Status History. */
export const OUTAGE_MARK = "Entered from paper (outage import)";
export const OUTAGE_IMPORT_PATH = "/admin/owner-settings/outage-import";
export const MAX_LINES = 200;

export type Who = { userId: number | null; role: string; name?: string | null };
export type ParsedLine = {
  n: number;
  raw: string;
  name: string;
  phone: string;
  eventDate: string;
  pickupDate: string;
  items: { productId: number; qty: number; name: string }[];
  address: string;
  note: string;
  mutzeNote: string | null;
  /** A333: a past order from before the system (only while pastOrderImportOn is on) */
  past?: boolean;
};
export type LineResult = { n: number; raw: string; verdict: "book" | "booked" | "taken" | "bad"; why: string; orderId?: number };

/** Off, or not allowed: the refusal (null = may use it). Delivery accounts are always refused. */
export function outageImportRefusal(st: Record<string, unknown>, who: Who | null): string | null {
  if (st.outageImportOn !== true) return "Paper Order Import is switched off (All Settings: Paper Order Import After an Outage).";
  if (!who || who.role === "delivery") return "Only the Owner can import paper orders.";
  return null;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** 12/24/2026, 12/24/26, 12-24-2026 or 2026-12-24 to YYYY-MM-DD (null = not a date). */
export function parseDate(raw: string): string | null {
  const t = raw.trim();
  let y: number, m: number, d: number;
  let hit = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (hit) [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else if ((hit = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/))) [m, d, y] = [Number(hit[1]), Number(hit[2]), Number(hit[3].length === 2 ? `20${hit[3]}` : hit[3])];
  else return null;
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isValidISO(iso) ? iso : null;
}

/** "2 x Royal Castle, Cotton Candy Machine x 1; 6 Laser Guns" to the Catalog's items (or the problem). */
export function parseItems(raw: string, products: { id: number; name: string; active: boolean }[]): { items: { productId: number; qty: number; name: string }[] } | { problem: string } {
  const byName = new Map(products.map((p) => [norm(p.name), p]));
  const items: { productId: number; qty: number; name: string }[] = [];
  const parts = raw.split(/[;,]/).map((x) => x.trim()).filter(Boolean);
  if (!parts.length) return { problem: "No items written." };
  for (const part of parts) {
    let qty = 1;
    let name = part;
    // the whole piece first, so an item whose name starts with a number ("6 Laser Guns") is found as itself
    if (!byName.has(norm(part))) {
      const front = part.match(/^(\d+(?:\.\d+)?)\s*(?:x|×|\*)?\s+(.+)$/i) ?? part.match(/^(\d+(?:\.\d+)?)\s*(?:x|×|\*)\s*(.+)$/i);
      const back = part.match(/^(.+?)\s+(?:x|×|\*)\s*(\d+(?:\.\d+)?)$/i);
      if (front) [qty, name] = [Number(front[1]), front[2]];
      else if (back) [name, qty] = [back[1], Number(back[2])];
    }
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) return { problem: `"${part}": each quantity must be a whole number from 1 to 99.` };
    const p = byName.get(norm(name));
    if (!p) return { problem: `No item called "${name.trim()}" in the Catalog (check the spelling).` };
    if (!p.active) return { problem: `"${p.name}" is turned off in the Catalog.` };
    const had = items.find((i) => i.productId === p.id);
    if (had) had.qty += qty;
    else items.push({ productId: p.id, qty, name: p.name });
  }
  if (items.some((i) => i.qty > 99)) return { problem: "Each quantity must be a whole number from 1 to 99." };
  return { items };
}

/** One pasted line to an order, or the reason it can't be read. Parts are separated by | or a tab. */
export async function parseLine(n: number, raw: string, products: { id: number; name: string; active: boolean }[], st: Awaited<ReturnType<typeof getSettings>>): Promise<ParsedLine | { n: number; raw: string; problem: string }> {
  const bad = (problem: string) => ({ n, raw, problem });
  const parts = (raw.includes("\t") ? raw.split("\t") : raw.split("|")).map((x) => x.trim());
  while (parts.length > 5 && parts[parts.length - 1] === "") parts.pop();
  if (parts.length < 5 || parts.length > 6) return bad(`Needs 5 or 6 parts separated by | (name | phone | event date | items | address | note); found ${parts.length}.`);
  const [name, phoneRaw, dateRaw, itemsRaw, address, note = ""] = parts;
  if (!name) return bad("The customer's name is missing.");
  const phone = toE164(phoneRaw);
  if (!phone) return bad("The phone number doesn't look right.");
  const eventDate = parseDate(dateRaw);
  if (!eventDate) return bad("The event date isn't a date (write it like 12/24/2026 or 2026-12-24).");
  // Main proof 4, A333 (pastOrderImportOn, Off = refused, as today): a past order from before the system is recorded
  // as a finished order (Picked Up), for the customer's history only
  const past = eventDate < todayISO();
  if (past && !pastOrderImportOn(st as unknown as Record<string, unknown>)) return bad("That event date is in the past.");
  // the same day rules as New Booking: closed days refused, except a Saturday night by staff (Mutze Shabbos)
  const dateCheck = checkEventDate(eventDate, st);
  const mutze = dateCheck.ok ? null : staffMutze(eventDate, st as never);
  if (!dateCheck.ok && !mutze?.ok) return bad(dateCheck.message ?? "We're closed on that day.");
  const it = parseItems(itemsRaw, products);
  if ("problem" in it) return bad(it.problem);
  if (!address) return bad("The address is missing.");
  // the same address check as New Booking: delivery always applies, so the address must be one that can be priced
  const problem = await (await import("@/lib/order-pricing")).addressProblem(address, st, eventDate);
  if (problem) return bad(problem);
  return {
    n,
    raw,
    name,
    phone,
    eventDate,
    pickupDate: mutze?.ok ? mutze.pickupDate : pickupDateFor(eventDate, st),
    items: it.items,
    address,
    note,
    mutzeNote: mutze?.ok ? `Mutze Shabbos: ${mutze.deliveryLabel.replace("Mutze Shabbos, d", "D")}; pickup ${mutze.pickupLabel}.` : null,
    ...(past ? { past: true } : {}),
  };
}

/**
 * Main proof 4 (Dec 3, 2026), checklist A333 (Complete Rental Appendix A p35, "Record past orders from before the
 * system: enter older events for history"). Switch pastOrderImportOn, Off to start = a past date is refused, as today.
 * On: a line with a past event date is entered through the same import, then marked Picked Up (a finished order, so it
 * never holds stock), with no units assigned, no price worked out (totals stay empty; the paper price goes in the
 * note), no payment and nothing sent. Its note and Status History say it is a past order from before the system.
 */
export const pastOrderImportOn = (st: Record<string, unknown>) => st.pastOrderImportOn === true || st.pastOrderImportOn === "true";
export const PAST_MARK = "a past order from before the system";

/** An order already imported from paper for this phone and day (pressing Confirm twice never books it twice). */
async function alreadyImported(phone: string, eventDate: string): Promise<number | null> {
  const r = await db.execute(sql`SELECT o.id FROM orders o JOIN customers c ON c.id = o.customer_id
    WHERE c.phone = ${phone} AND o.event_date = ${eventDate} AND o.status <> 'CANCELLED' AND o.notes LIKE ${`%${OUTAGE_MARK}%`} ORDER BY o.id LIMIT 1`);
  return ((r.rows[0] as { id?: number } | undefined)?.id ?? null) as number | null;
}

async function readLines(text: string) {
  const st = await getSettings();
  const products = await db.select({ id: schema.products.id, name: schema.products.name, active: schema.products.active }).from(schema.products);
  const lines = String(text ?? "")
    .split(/\r?\n/)
    .map((raw, i) => ({ n: i + 1, raw: raw.trim() }))
    .filter((l) => l.raw);
  const out: (ParsedLine | { n: number; raw: string; problem: string })[] = [];
  for (const l of lines) {
    const p = await parseLine(l.n, l.raw, products, st);
    if ("problem" in p) out.push(p);
    else {
      const had = await alreadyImported(p.phone, p.eventDate);
      out.push(had ? { n: l.n, raw: l.raw, problem: `Already entered from paper as order #${orderNumber(had)}.` } : p);
    }
  }
  return out;
}

function takenWhy(r: { reason: string; free?: number; message?: string; productId?: number }, p: ParsedLine): { verdict: "taken" | "bad"; why: string } {
  const item = p.items.find((i) => i.productId === r.productId)?.name ?? "an item";
  if (r.reason === "unavailable") return { verdict: "taken", why: `Taken: ${r.message ? r.message : `${item} has only ${r.free ?? 0} free`} on ${dualDate(p.eventDate)}.` };
  if (r.reason === "needs_maze") return { verdict: "bad", why: "The additional laser gun packs go only with an inflatable maze on the same order." };
  if (r.reason === "inactive") return { verdict: "bad", why: `"${item}" is turned off in the Catalog.` };
  return { verdict: "bad", why: "This order could not be checked." };
}

/** The dry run: what Confirm would do with each line. Nothing is saved. */
export async function outageDryRun(text: string, who: Who | null): Promise<{ ok: false; message: string } | { ok: true; lines: LineResult[] }> {
  const no = outageImportRefusal((await getSettings()) as unknown as Record<string, unknown>, who);
  if (no) return { ok: false, message: no };
  const read = await readLines(text);
  if (!read.length) return { ok: false, message: "Paste at least one order, one per line." };
  if (read.length > MAX_LINES) return { ok: false, message: `At most ${MAX_LINES} orders at a time.` };
  const good = read.filter((l): l is ParsedLine => !("problem" in l));
  const { tryOrdersUndone } = await import("@/lib/orders");
  const tried = await tryOrdersUndone(good.map((p) => ({ items: p.items, eventDate: p.eventDate, pickupDate: p.pickupDate })));
  const lines = read.map((l): LineResult => {
    if ("problem" in l) return { n: l.n, raw: l.raw, verdict: "bad", why: l.problem };
    const r = tried[good.indexOf(l)];
    if (r.ok) return { n: l.n, raw: l.raw, verdict: "book", why: `Would book for ${dualDate(l.eventDate)}.` };
    return { n: l.n, raw: l.raw, ...takenWhy(r, l) };
  });
  return { ok: true, lines };
}

/** Eastern time, for the note on the order. */
function eastern(at: Date): string {
  return at.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }) + " ET";
}

/**
 * Confirm: every line that can be booked now is booked, one after the other, with createOrderWithItems (the stock is
 * checked again under its locks, so a unit taken since the dry run shows as taken). Booked unpaid and confirmed, like
 * New Booking's "pay later": no payment, no charge, no text or email to the customer.
 */
export async function outageConfirm(text: string, who: Who | null): Promise<{ ok: false; message: string } | { ok: true; lines: LineResult[] }> {
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const no = outageImportRefusal(st, who);
  if (no) return { ok: false, message: no };
  {
    // Abraham, Nov 14, 2026: no booking on Shabbos or Yom Tov (the same lock as New Booking)
    const { bookingLock } = await import("@/lib/jewish-calendar");
    const lock = bookingLock((await import("@/lib/clock")).calendarNow(), await getSettings());
    const { writtenShabbos } = await import("@/lib/written-shabbos");
    if (lock.locked) return { ok: false, message: writtenShabbos(`Booking is closed on ${lock.reason}. It opens again after ${lock.reason}.`) };
  }
  const read = await readLines(text);
  if (!read.length) return { ok: false, message: "Paste at least one order, one per line." };
  if (read.length > MAX_LINES) return { ok: false, message: `At most ${MAX_LINES} orders at a time.` };
  const O = await import("@/lib/orders");
  const lines: LineResult[] = [];
  const by = who!.name?.trim() || (who!.role === "owner" ? "the Owner" : "staff");
  for (const l of read) {
    if ("problem" in l) {
      lines.push({ n: l.n, raw: l.raw, verdict: "bad", why: l.problem });
      continue;
    }
    const at = new Date();
    const mark = l.past ? `${OUTAGE_MARK}, ${PAST_MARK}, by ${by}, ${eastern(at)}.` : `${OUTAGE_MARK} by ${by}, ${eastern(at)}.`;
    const r = await O.createOrderWithItems({
      items: l.items.map((i) => ({ productId: i.productId, qty: i.qty })),
      eventDate: l.eventDate,
      pickupDate: l.pickupDate,
      channel: "POS",
      status: "CONFIRMED",
      customer: { name: l.name, phone: l.phone, email: null, address: l.address },
      notes: [mark, l.mutzeNote, l.note ? `Paper note: ${l.note}` : null].filter(Boolean).join(" "),
      paymentMethod: null,
      paidCents: 0,
    });
    if (!r.ok) {
      if ("previewGuard" in r) {
        lines.push({ n: l.n, raw: l.raw, verdict: "bad", why: (await import("@/lib/preview-write-guard")).PREVIEW_WRITE_MESSAGE });
        continue;
      }
      lines.push({ n: l.n, raw: l.raw, ...takenWhy(r as { reason: string; free?: number; message?: string }, l) });
      continue;
    }
    const id = r.orderId;
    // Placed By: the staff member who imported it
    await db.update(schema.orders).set({ createdByStaffId: who!.userId ?? null, createdByRole: who!.role as never, createdByName: who!.name ?? null }).where(eq(schema.orders.id, id));
    // Status History: the first line (written by the database when the order was made) says where it came from
    const named = await db
      .update(schema.orderStatusHistory)
      .set({ reason: mark, userId: who!.userId ?? null })
      .where(and(eq(schema.orderStatusHistory.orderId, id), isNull(schema.orderStatusHistory.reason)))
      .returning({ id: schema.orderStatusHistory.id });
    if (!named.length) await db.insert(schema.orderStatusHistory).values({ orderId: id, fromStatus: null, toStatus: "CONFIRMED", userId: who!.userId ?? null, reason: mark });
    await db.insert(schema.auditLog).values({ userId: who!.userId ?? null, action: "order.outage_import", entityType: "order", entityId: String(id), after: { line: l.raw, by, at: at.toISOString(), eventDate: l.eventDate, items: l.items, ...(l.past ? { past: true } : {}) } });
    if (l.past) {
      // A333: a finished order for history only (never holds stock); no units, no price, no payment, nothing sent
      await db.update(schema.orders).set({ status: "PICKED_UP" }).where(eq(schema.orders.id, id));
      await db.update(schema.orderStatusHistory).set({ reason: mark, userId: who!.userId ?? null }).where(and(eq(schema.orderStatusHistory.orderId, id), eq(schema.orderStatusHistory.toStatus, "PICKED_UP"), isNull(schema.orderStatusHistory.reason)));
      lines.push({ n: l.n, raw: l.raw, verdict: "booked", why: `Recorded as past order #${orderNumber(id)} for ${dualDate(l.eventDate)} (Picked Up).`, orderId: id });
      continue;
    }
    // as New Booking's pay-later booking: totals, units for the confirmed days, the price (items, delivery, tax)
    await O.refreshOrderTotals(id);
    await (await import("@/lib/units")).assignUnits(id);
    await (await import("@/lib/order-pricing")).ensurePriced(id);
    lines.push({ n: l.n, raw: l.raw, verdict: "booked", why: `Booked as order #${orderNumber(id)} for ${dualDate(l.eventDate)}.`, orderId: id });
  }
  return { ok: true, lines };
}

/** The example line shown on the page and in the runbook. */
export const EXAMPLE_LINE = "Sara Klein | 845-555-0177 | 12/24/2026 | 2 x Royal Castle, Cotton Candy Machine | 12 Forest Road, Monroe NY 10950 | Wants it by 10 AM";
