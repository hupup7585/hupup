import QRCode from "qrcode";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan, Abraham's list of Dec 3, 2026, 2:52 PM ET (Admin, scanning): A278-A289, CR-B104, ED-15, A849. Switch
 * scanOn (Off = no Scan page and no labels, exactly as today). Each equipment unit's code (Units) is its label: a QR
 * code that opens the Scan page for that unit, printed on any printer or label printer from the browser. A hand scanner
 * that types (most do) works in the Scan box. Scans are records only: they never change a unit's status, an order or
 * money (damage stays on the return checklist). Nothing is sent. Future phase (backend only): an offline scan queue
 * for the phone app.
 * - A278 / A279 / A287: labels for every unit of an item, or one unit again (reprint)
 * - A280: pre-printed barcodes matched to units (pasted lines: unit code, barcode)
 * - A281 / A282: scan out (load) and scan in (return) for an order; the box stays ready for the next scan
 * - A283: a count typed by hand for items without units, with a reason
 * - A284: undo a scan (kept, marked undone)
 * - A285: each result has a state: ok (green), already scanned (amber), not on this order or unknown code (red)
 * - A286: scan history per order and per unit, with who and when
 * - A288: scan to see the unit (item, status, place, notes)
 * - A289: set a unit aside for an order by scanning
 * - ED-15: the load checklist (needed, scanned, missing) and the unit's place (bin)
 */
type St = Record<string, unknown> | null | undefined;
export const scanOn = (st: St) => st?.scanOn === true;
export class ScanError extends Error {}
type Who = { userId: number | null; role: string };
export const SCAN_MODES = [
  ["out", "Load (Out)"],
  ["in", "Return (In)"],
  ["aside", "Set Aside"],
  ["view", "Look Up"],
] as const;
export type ScanMode = (typeof SCAN_MODES)[number][0];
export type ScanState = "ok" | "again" | "wrong";
export const STATE_CLASS: Record<ScanState, string> = { ok: "bg-[#E3F8EF] text-[#13895C]", again: "bg-[#FFF4D6] text-[#A87800]", wrong: "bg-[#FFE6E4] text-[#C83A2F]" };
const clean = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

/** The QR picture (an SVG) for a unit's label. It opens the Scan page with the code. */
export async function labelSvg(code: string, baseUrl: string): Promise<string> {
  return QRCode.toString(`${baseUrl.replace(/\/$/, "")}/admin/scan?code=${encodeURIComponent(code)}`, { type: "svg", errorCorrectionLevel: "M", margin: 1 });
}

/** A280: "unit code, barcode" lines. Returns how many were matched; unknown unit codes are named. record: staff_entries "unit_barcode". */
export async function importBarcodes(text: string, who: Who): Promise<{ saved: number; unknown: string[] }> {
  if (who.role !== "owner" && who.role !== "secretary") throw new ScanError("Only the Owner or the Secretary can match barcodes.");
  const pairs = String(text ?? "").split(/\r?\n/).map((l) => l.split(/[,\t]/).map((x) => x.trim())).filter((p) => p[0] && p[1]).slice(0, 500);
  if (!pairs.length) throw new ScanError("Paste at least one line: unit code, barcode.");
  if (pairs.some(([, b]) => !/^[\w\-.:/]{3,80}$/.test(b))) throw new ScanError("A barcode can only have letters, numbers and - . : /");
  const units = await db.select({ id: schema.equipmentUnits.id, code: schema.equipmentUnits.code }).from(schema.equipmentUnits).where(inArray(schema.equipmentUnits.code, pairs.map((p) => p[0])));
  const byCode = new Map(units.map((u) => [u.code, u.id]));
  const unknown: string[] = [];
  let saved = 0;
  const old = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "unit_barcode"), eq(schema.staffEntries.status, "open")));
  for (const [code, barcode] of pairs) {
    const unitId = byCode.get(code);
    if (!unitId) {
      unknown.push(code);
      continue;
    }
    for (const o of old.filter((x) => x.data.unitId === unitId || x.data.barcode === barcode)) await db.update(schema.staffEntries).set({ status: "replaced", decidedBy: who.userId, decidedAt: new Date() }).where(eq(schema.staffEntries.id, o.id));
    await db.insert(schema.staffEntries).values({ kind: "unit_barcode", userId: who.userId, data: { unitId, barcode } });
    saved++;
  }
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "scan.barcodes", entityType: "unit", entityId: "0", after: { saved, unknown } });
  return { saved, unknown };
}

/** A unit by its own code or a matched pre-printed barcode. */
export async function unitByCode(code: string) {
  const c = clean(code, 80);
  if (!c) return null;
  const [u] = await db.select().from(schema.equipmentUnits).where(eq(schema.equipmentUnits.code, c)).limit(1);
  if (u) return u;
  const [m] = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "unit_barcode"), eq(schema.staffEntries.status, "open"), sql`${schema.staffEntries.data}->>'barcode' = ${c}`)).limit(1);
  if (!m) return null;
  const [u2] = await db.select().from(schema.equipmentUnits).where(eq(schema.equipmentUnits.id, Number(m.data.unitId))).limit(1);
  return u2 ?? null;
}

export type ScanResult = { state: ScanState; message: string; scanId: number | null; unit: typeof schema.equipmentUnits.$inferSelect | null; productName: string | null };

/** A281 / A282 / A285 / A289 / A288: one scan. Every scan except Look Up is kept (A286). record: staff_entries "scan". */
export async function scan(code: string, mode: string, orderId: number | null, who: Who): Promise<ScanResult> {
  if (who.role !== "owner" && who.role !== "secretary" && who.role !== "delivery") throw new ScanError("Not allowed.");
  if (!SCAN_MODES.some(([k]) => k === mode)) throw new ScanError("Choose Load, Return, Set Aside or Look Up.");
  const u = await unitByCode(code);
  const [p] = u ? await db.select({ name: schema.products.name }).from(schema.products).where(eq(schema.products.id, u.productId)).limit(1) : [];
  const productName = p?.name ?? null;
  if (mode === "view") return { state: u ? "ok" : "wrong", message: u ? `${productName ?? "Item"}, unit ${u.code}` : `No unit has the code ${clean(code, 80)}.`, scanId: null, unit: u, productName };
  if (!orderId) throw new ScanError("Type the order number first.");
  const [o] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new ScanError("Order not found.");
  let state: ScanState = "ok";
  let message: string;
  if (!u) {
    state = "wrong";
    message = `No unit has the code ${clean(code, 80)}.`;
  } else {
    const lines = await db.select({ productId: schema.orderItems.productId, qty: schema.orderItems.qty }).from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
    const done = (await scansFor(orderId)).filter((s) => s.data.mode === mode && s.data.state === "ok");
    if (mode !== "aside" && !lines.some((l) => l.productId === u.productId)) {
      state = "wrong";
      message = `${productName ?? "This item"} (unit ${u.code}) is not on order ${orderId}.`;
    } else if (done.some((s) => s.data.unitId === u.id)) {
      state = "again";
      message = `Unit ${u.code} was already scanned for this order.`;
    } else {
      const need = lines.filter((l) => l.productId === u.productId).reduce((a, l) => a + l.qty, 0);
      const have = done.filter((s) => s.data.productId === u.productId).reduce((a, s) => a + Number(s.data.qty ?? 1), 0);
      if (mode !== "aside" && have >= need) {
        state = "again";
        message = `All ${need} of ${productName ?? "this item"} are already scanned for this order.`;
      } else message = `${productName ?? "Item"}, unit ${u.code}: ${mode === "out" ? "loaded" : mode === "in" ? "returned" : "set aside"}.`;
    }
  }
  const [r] = await db.insert(schema.staffEntries).values({ kind: "scan", userId: who.userId, orderId, data: { code: clean(code, 80), mode, state, unitId: u?.id ?? null, productId: u?.productId ?? null, qty: 1 } }).returning({ id: schema.staffEntries.id });
  return { state, message, scanId: r.id, unit: u, productName };
}

/** A283: a count typed by hand (items without units, or a label that will not scan), with a reason. */
export async function manualCount(orderId: number, productId: number, qty: number, mode: string, reason: string, who: Who) {
  if (who.role !== "owner" && who.role !== "secretary" && who.role !== "delivery") throw new ScanError("Not allowed.");
  if (mode !== "out" && mode !== "in") throw new ScanError("Choose Load or Return.");
  if (!Number.isInteger(qty) || qty < 1 || qty > 99) throw new ScanError("The count must be a whole number from 1 to 99.");
  const why = clean(reason, 200);
  if (!why || /[<>]/.test(why)) throw new ScanError("Give the reason for typing the count.");
  const [line] = await db.select().from(schema.orderItems).where(and(eq(schema.orderItems.orderId, orderId), eq(schema.orderItems.productId, productId))).limit(1);
  if (!line) throw new ScanError("That item is not on this order.");
  await db.insert(schema.staffEntries).values({ kind: "scan", userId: who.userId, orderId, data: { code: "", mode, state: "ok", unitId: null, productId, qty, manual: true, reason: why } });
}

/** A284: undo one scan (kept, marked undone). */
export async function undoScan(scanId: number, who: Who) {
  const [s] = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.id, scanId), eq(schema.staffEntries.kind, "scan"), eq(schema.staffEntries.status, "open"))).limit(1);
  if (!s) throw new ScanError("That scan is not there or was undone already.");
  if (who.role === "delivery" && s.userId !== who.userId) throw new ScanError("Only the person who scanned it, the Owner or the Secretary can undo it.");
  await db.update(schema.staffEntries).set({ status: "removed", decidedBy: who.userId, decidedAt: new Date() }).where(eq(schema.staffEntries.id, scanId));
}

/** A286: the scans of an order (or of a unit), newest first; undone ones are included and marked. */
export async function scansFor(orderId: number, includeUndone = false) {
  const rows = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "scan"), eq(schema.staffEntries.orderId, orderId))).orderBy(desc(schema.staffEntries.createdAt), desc(schema.staffEntries.id));
  return includeUndone ? rows : rows.filter((r) => r.status === "open");
}
export async function scansForUnit(unitId: number) {
  return db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "scan"), sql`(${schema.staffEntries.data}->>'unitId')::int = ${unitId}`)).orderBy(desc(schema.staffEntries.createdAt)).limit(100);
}

/** ED-15: the load (or return) checklist of an order. */
export async function checklist(orderId: number, mode: "out" | "in") {
  const lines = await db.select({ productId: schema.orderItems.productId, qty: schema.orderItems.qty, name: schema.products.name }).from(schema.orderItems).innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId)).where(eq(schema.orderItems.orderId, orderId));
  const done = (await scansFor(orderId)).filter((s) => s.data.mode === mode && s.data.state === "ok");
  const by = new Map<number, { productId: number; name: string; need: number; have: number }>();
  for (const l of lines) {
    const cur = by.get(l.productId) ?? { productId: l.productId, name: l.name, need: 0, have: 0 };
    cur.need += l.qty;
    by.set(l.productId, cur);
  }
  for (const s of done) {
    const cur = by.get(Number(s.data.productId));
    if (cur) cur.have += Number(s.data.qty ?? 1);
  }
  const rows = [...by.values()].map((r) => ({ ...r, missing: Math.max(0, r.need - r.have) }));
  return { rows, complete: rows.every((r) => r.missing === 0) };
}

/** A849: hardware (nothing is bought by this code; costs for the Owner to decide). */
export const HARDWARE_NOTE = "Any printer can print the labels from the browser. A thermal label printer costs about $30 to $200, a hand scanner about $25 to $100. Phones can open a label with the camera.";
