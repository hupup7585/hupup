import { and, eq, gt, gte, inArray, isNull, lte, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays } from "@/lib/dates";
import { staffDeliveryDay } from "@/lib/mutze-night";
import { itemPhoto } from "@/lib/item-name";
import { orderNumber } from "@/lib/order-number";

/**
 * New plan, Abraham's list of Dec 3, 2026, 2:52 PM ET (Admin, pull sheets). The Pull Sheet page, staff only, behind
 * pullSheetOn (Off = no page; Deliveries and its Packing List stay exactly as today). Options, each its own setting:
 * - A448 a tick for each line, A449 the Owner's own stages (pullStages, one a line; the first is "not started")
 * - A451 grouped by category, A453 one team member's stops, A454 the delivery time on each stop
 * - A455 item pictures (pullSheetImageSize: none, small, large), A456 download as a spreadsheet
 * - A457 packing list templates (pullKits: "Item name = Blower, 4 Stakes, Tarp", one a line)
 * - A459 a stop can be closed (all pulled) and opened again, A462 a line whose quantity changed after it was pulled is
 *   marked "Changed since pulled", A577 multiples listed one by one (pullSplitMultiples)
 * - A579 what is already on the truck, A769 a fulfillment report of items out and back in a date range
 * - A303 things to bring that are not charged (pullOnlyOn) are listed with their stop
 * Nothing here changes an order, money, stock or a customer, and nothing is sent.
 */
type St = Record<string, unknown> | null | undefined;
export const pullSheetOn = (st: St) => st?.pullSheetOn === true;

export const DEFAULT_STAGES = ["Not Pulled", "Pulled", "Loaded"];
export function stagesOf(st: St): string[] {
  const own = String(st?.pullStages ?? "").split(/\r?\n/).map((s) => s.trim().slice(0, 30)).filter((s) => s && !/[<>]/.test(s));
  const list = [...new Set(own)].slice(0, 8);
  return list.length >= 2 ? list : DEFAULT_STAGES;
}

/** A457: "Bounce House = Blower, 4 Stakes, Tarp" -> { "bounce house": [{name:"Blower",qty:1}, {name:"Stakes",qty:4}, ...] } */
export function parseKits(raw: unknown): Map<string, { name: string; qty: number }[]> {
  const out = new Map<string, { name: string; qty: number }[]>();
  for (const line of String(raw ?? "").split(/\r?\n/)) {
    const m = line.match(/^\s*([^=<>]{1,80}?)\s*=\s*([^<>]{1,300})$/);
    if (!m) continue;
    const parts = m[2].split(",").map((p) => p.trim()).filter(Boolean).map((p) => {
      const q = p.match(/^(\d{1,2})\s*(?:x\s*)?(.+)$/i);
      return q ? { name: q[2].trim().slice(0, 60), qty: Math.max(1, Number(q[1])) } : { name: p.slice(0, 60), qty: 1 };
    });
    if (parts.length) out.set(m[1].trim().toLowerCase(), parts.slice(0, 12));
  }
  return out;
}

export type PullLine = { key: string; name: string; qty: number; category: string; photo: string | null; source: "item" | "kit" | "extra"; stage: string; changed: boolean };
export type PullStop = { orderId: number; kind: "delivery" | "pickup"; time: string | null; driverId: number | null; customer: string | null; status: string; closed: boolean; lines: PullLine[] };

const STAGE = "pull_stage";
const CLOSE = "pull_close";

type Opts = { driverId?: number | null; split?: boolean };

/** The day's stops with their lines (deliveries going out and pickups coming back), like Deliveries shows them. */
export async function pullSheet(day: string, st: St, opts: Opts = {}): Promise<PullStop[]> {
  const cutoff = String(st?.mutzeNightCutoff ?? "");
  const rows = (
    await db
      .select()
      .from(schema.orders)
      .where(and(or(inArray(schema.orders.status, ["CONFIRMED", "DELIVERED", "PICKED_UP"]), and(eq(schema.orders.status, "PENDING_PAYMENT"), gt(schema.orders.paidCents, 0), isNull(schema.orders.holdExpiresAt))), or(eq(schema.orders.eventDate, day), eq(schema.orders.eventDate, addDays(day, 1)), eq(schema.orders.pickupDate, day))))
  ).filter((o) => o.pickupDate === day || staffDeliveryDay(o.eventDate, o.deliveryTime, cutoff) === day);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const items = await db
    .select({ orderId: schema.orderItems.orderId, productId: schema.orderItems.productId, qty: schema.orderItems.qty, name: schema.products.name, imageUrl: schema.products.imageUrl, category: schema.categories.name, catImage: schema.categories.imageUrl })
    .from(schema.orderItems)
    .innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
    .innerJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .where(inArray(schema.orderItems.orderId, ids));
  const kits = parseKits(st?.pullKits);
  // A222: a staff-only photo link set in Item Tools wins over the Catalog picture (only while itemExtrasOn is on)
  const IT = await import("@/lib/item-tools");
  const staffPhotos = IT.itemExtrasOn(st) ? await IT.extrasFor([...new Set(items.map((i) => i.productId))]) : new Map();
  const extras = st?.pullOnlyOn === true ? await (await import("@/lib/order-line-tools")).pullOnlyFor(ids) : [];
  const saved = await savedStages(day, ids);
  const closed = await closedStops(day, ids);
  const stages = stagesOf(st);
  const custIds = rows.map((r) => r.customerId).filter((x): x is number => Boolean(x));
  const names = new Map(custIds.length ? (await db.select({ id: schema.customers.id, name: schema.customers.name }).from(schema.customers).where(inArray(schema.customers.id, custIds))).map((c) => [c.id, c.name]) : []);
  const stops: PullStop[] = [];
  for (const o of rows) {
    const kinds: ("delivery" | "pickup")[] = [];
    if (staffDeliveryDay(o.eventDate, o.deliveryTime, cutoff) === day) kinds.push("delivery");
    if (o.pickupDate === day) kinds.push("pickup");
    for (const kind of kinds) {
      const driverId = kind === "delivery" ? o.deliveryDriverId : o.pickupDriverId;
      if (opts.driverId && driverId !== opts.driverId) continue;
      const base: Omit<PullLine, "stage" | "changed">[] = [];
      const byProduct = new Map<number, (typeof items)[number] & { qty: number }>();
      for (const it of items) if (it.orderId === o.id) byProduct.set(it.productId, { ...it, qty: (byProduct.get(it.productId)?.qty ?? 0) + it.qty });
      for (const it of byProduct.values()) {
        base.push({ key: `p${it.productId}`, name: it.name, qty: it.qty, category: it.category, photo: staffPhotos.get(it.productId)?.staffPhotoUrl ?? itemPhoto({ imageUrl: it.imageUrl }, { imageUrl: it.catImage }), source: "item" });
        (kits.get(it.name.toLowerCase()) ?? []).forEach((k, i) => base.push({ key: `p${it.productId}k${i}`, name: k.name, qty: k.qty * it.qty, category: it.category, photo: null, source: "kit" }));
      }
      for (const e of extras) if (e.orderId === o.id) base.push({ key: `x${e.id}`, name: e.name, qty: e.qty, category: "Things to Bring", photo: null, source: "extra" });
      const lines: PullLine[] = [];
      for (const l of base) {
        const parts = opts.split && l.qty > 1 ? Array.from({ length: Math.min(l.qty, 50) }, (_, i) => ({ ...l, key: `${l.key}u${i + 1}`, name: `${l.name} (${i + 1} of ${l.qty})`, qty: 1 })) : [l];
        for (const p of parts) {
          const s = saved.get(`${o.id}|${kind}|${p.key}`);
          const stage = s && stages.includes(s.stage) ? s.stage : stages[0];
          lines.push({ ...p, stage, changed: Boolean(s && stage !== stages[0] && s.qty !== p.qty) });
        }
      }
      stops.push({ orderId: o.id, kind, time: kind === "delivery" ? (o.deliveryTime ?? null) : null, driverId: driverId ?? null, customer: o.customerId ? (names.get(o.customerId) ?? null) : null, status: o.status, closed: closed.has(`${o.id}|${kind}`), lines });
    }
  }
  return stops.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "pickup" ? -1 : 1) || (a.time ?? "99").localeCompare(b.time ?? "99") || a.orderId - b.orderId);
}

async function savedStages(day: string, ids: number[]) {
  const rows = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, STAGE), eq(schema.staffEntries.status, "open"), inArray(schema.staffEntries.orderId, ids)));
  const m = new Map<string, { id: number; stage: string; qty: number }>();
  for (const r of rows.sort((a, b) => a.id - b.id)) if (r.data.day === day) m.set(`${r.orderId}|${r.data.stop}|${r.data.key}`, { id: r.id, stage: String(r.data.stage), qty: Number(r.data.qty) });
  return m;
}
async function closedStops(day: string, ids: number[]) {
  const rows = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, CLOSE), eq(schema.staffEntries.status, "open"), inArray(schema.staffEntries.orderId, ids)));
  return new Set(rows.filter((r) => r.data.day === day).map((r) => `${r.orderId}|${r.data.stop}`));
}

export class PullError extends Error {}
type Who = { userId: number | null };

/** A448/A449/A462: set one line's stage (the quantity at that moment is kept, to spot a later change). record: auditLog "pull.stage". */
export async function setStage(day: string, orderId: number, stop: string, key: string, stage: string, qty: number, st: St, who: Who) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || (stop !== "delivery" && stop !== "pickup") || !/^[a-z0-9]{1,40}$/i.test(key)) throw new PullError("Not found.");
  if (!stagesOf(st).includes(stage)) throw new PullError("Choose one of the stages.");
  const prev = (await savedStages(day, [orderId])).get(`${orderId}|${stop}|${key}`);
  if (prev) await db.update(schema.staffEntries).set({ status: "replaced", decidedBy: who.userId, decidedAt: new Date() }).where(eq(schema.staffEntries.id, prev.id));
  await db.insert(schema.staffEntries).values({ kind: STAGE, orderId, userId: who.userId, data: { day, stop, key, stage, qty } });
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "pull.stage", entityType: "order", entityId: String(orderId), before: prev ? { stage: prev.stage } : null, after: { day, stop, key, stage, qty } });
}

/** A459: close a stop (everything pulled) or open it again. record: auditLog "pull.close". */
export async function setClosed(day: string, orderId: number, stop: string, close: boolean, who: Who) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || (stop !== "delivery" && stop !== "pickup")) throw new PullError("Not found.");
  const rows = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, CLOSE), eq(schema.staffEntries.status, "open"), eq(schema.staffEntries.orderId, orderId)));
  const cur = rows.find((r) => r.data.day === day && r.data.stop === stop);
  if (close && !cur) await db.insert(schema.staffEntries).values({ kind: CLOSE, orderId, userId: who.userId, data: { day, stop } });
  if (!close && cur) await db.update(schema.staffEntries).set({ status: "reopened", decidedBy: who.userId, decidedAt: new Date() }).where(eq(schema.staffEntries.id, cur.id));
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "pull.close", entityType: "order", entityId: String(orderId), after: { day, stop, closed: close } });
}

/** A451: lines added up by category (then name). */
export function byCategory(stops: PullStop[], kind: "delivery" | "pickup"): { category: string; lines: { name: string; qty: number }[] }[] {
  const m = new Map<string, Map<string, number>>();
  for (const s of stops) if (s.kind === kind) for (const l of s.lines) {
    const c = m.get(l.category) ?? new Map<string, number>();
    c.set(l.name, (c.get(l.name) ?? 0) + l.qty);
    m.set(l.category, c);
  }
  return [...m].sort((a, b) => a[0].localeCompare(b[0])).map(([category, c]) => ({ category, lines: [...c].map(([name, qty]) => ({ name, qty })).sort((a, b) => a.name.localeCompare(b.name)) }));
}

/** A579: already on the truck: delivery lines at the last stage whose stop is not delivered yet, and pickups already picked up. */
export function onTheTruck(stops: PullStop[], st: St): { name: string; qty: number; orderId: number }[] {
  const last = stagesOf(st).at(-1);
  const out: { name: string; qty: number; orderId: number }[] = [];
  for (const s of stops) {
    if (s.kind === "delivery" && s.status !== "DELIVERED" && s.status !== "PICKED_UP") for (const l of s.lines) if (l.stage === last) out.push({ name: l.name, qty: l.qty, orderId: s.orderId });
    if (s.kind === "pickup" && s.status === "PICKED_UP") for (const l of s.lines) out.push({ name: l.name, qty: l.qty, orderId: s.orderId });
  }
  return out;
}

/** A769: items going out and coming back in a date range (by event and pickup date), added up. At most 62 days. */
export async function fulfillmentReport(from: string, to: string): Promise<{ name: string; out: number; back: number }[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) throw new PullError("Choose a From and a To date.");
  if (addDays(from, 62) < to) throw new PullError("Choose up to 62 days.");
  const live = or(inArray(schema.orders.status, ["CONFIRMED", "DELIVERED", "PICKED_UP"]), and(eq(schema.orders.status, "PENDING_PAYMENT"), gt(schema.orders.paidCents, 0), isNull(schema.orders.holdExpiresAt)));
  const q = (col: typeof schema.orders.eventDate | typeof schema.orders.pickupDate) =>
    db
      .select({ name: schema.products.name, qty: schema.orderItems.qty })
      .from(schema.orderItems)
      .innerJoin(schema.orders, eq(schema.orders.id, schema.orderItems.orderId))
      .innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
      .where(and(live, gte(col, from), lte(col, to)));
  const [out, back] = await Promise.all([q(schema.orders.eventDate), q(schema.orders.pickupDate)]);
  const m = new Map<string, { out: number; back: number }>();
  for (const r of out) m.set(r.name, { out: (m.get(r.name)?.out ?? 0) + r.qty, back: m.get(r.name)?.back ?? 0 });
  for (const r of back) m.set(r.name, { out: m.get(r.name)?.out ?? 0, back: (m.get(r.name)?.back ?? 0) + r.qty });
  return [...m].map(([name, v]) => ({ name, ...v })).sort((a, b) => a.name.localeCompare(b.name));
}

/** A456: the sheet as rows for a spreadsheet. */
export function sheetRows(stops: PullStop[]): string[][] {
  return stops.flatMap((s) => s.lines.map((l) => [orderNumber(s.orderId), s.kind === "delivery" ? "Going Out" : "Coming Back", s.time ?? "", s.customer ?? "", l.category, l.name, String(l.qty), l.stage, l.changed ? "Changed since pulled" : "", s.closed ? "Closed" : "Open"]));
}
export const SHEET_HEADER = ["Order", "Stop", "Time", "Customer", "Category", "Item", "Quantity", "Stage", "Note", "Stop Status"];
