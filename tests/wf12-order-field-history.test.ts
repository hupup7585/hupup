import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan WF-12 (Website-First p6 §4.4; plan item 13): "Change an order's address: its history shows the old and new
 * address, who changed it and when." Switch orderFieldHistoryOn, Off = today (nothing new written). The logs Admin
 * already keeps (order.edited, order.details, order.customer_edited, status history) are read back field by field, never
 * written twice.
 */
const who = vi.hoisted(() => ({ userId: null as number | null }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: who.userId, role: "owner", name: "Dina Owner" }), requireStaff: async () => ({ userId: who.userId, role: "owner", name: "Dina Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async (address: string | null) => (!address ? { ok: false, reason: "no_address" } : /monroe/i.test(address) ? { ok: true, zone: "Monroe", feeCents: 1500, kind: "area" } : { ok: false, reason: "outside" }),
}));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createOrderWithItems, editOrderItems, setOrderStatus } from "@/lib/orders";
import { ensurePriced } from "@/lib/order-pricing";
import { editPrefill } from "@/lib/edit-order";
import { editOrderAction } from "@/app/admin/(app)/pos/edit-actions";
import { updateDetailsAction } from "@/app/admin/(app)/orders/actions";
import { addServiceAction } from "@/app/admin/(app)/orders/[id]/services-actions";
import { moveForWeather } from "@/lib/weather-day";
import { listOrderFieldHistory } from "@/lib/order-field-history";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";

const ADDRESS = "12 Forest Road, Monroe, NY 10950";
const NEW_ADDRESS = "99 Other Road, Monroe, NY 10950";
let castle = 0;
let slide = 0;
let n = 0;
let ownerId = 0;

beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret-that-is-long-enough-123";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  ownerId = (await db.insert(schema.adminUsers).values({ name: "Dina Owner", phone: "+18455550100", role: "owner" }).returning())[0].id;
  who.userId = ownerId;
  const [c] = await db.insert(schema.categories).values({ name: "History Castles", sortOrder: 1 }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "History Castle", priceCents: 20000, quantity: 5, active: true }).returning())[0].id;
  slide = (await db.insert(schema.products).values({ categoryId: c.id, name: "History Slide", priceCents: 10000, quantity: 5, active: true }).returning())[0].id;
});

const on = (v: boolean) => saveSetting("orderFieldHistoryOn" as never, v as never);
async function booking(day = "2027-06-15") {
  n++;
  const r = await createOrderWithItems({ items: [{ productId: castle, qty: 1 }], eventDate: day, channel: "POS", status: "CONFIRMED", customer: { name: "Rivka Field", phone: `+1845555${String(7000 + n)}`, address: ADDRESS } });
  if (!r.ok) throw new Error(JSON.stringify(r));
  expect(await ensurePriced(r.orderId)).toBe(true);
  return r.orderId;
}
const input = async (id: number, change: Partial<Parameters<typeof editOrderAction>[1]> = {}) => {
  const p = (await editPrefill(id))!;
  return { date: p.date, items: p.items, ...p.form, thuSun: p.thuSun, ...change };
};
const fieldRows = async (id: number) =>
  (await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityId, String(id)), eq(schema.auditLog.action, "order.field_changed")))).map((r) => r.after as { field: string; from: unknown; to: unknown; by: number | null; via: string });

describe("WF-12: field-by-field order edit history (orderFieldHistoryOn, Off = today)", () => {
  it("is an Admin switch, Off to start", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).orderFieldHistoryOn).toBe(false);
    const d = configDefs().find((x) => x.key === "orderFieldHistoryOn");
    expect(d?.mode).toBe("edit");
    expect(d?.type).toBe("bool");
  });

  it("Off: Edit Order, a service and the address box write no new rows; the address change still reads back from today's log", async () => {
    await on(false);
    const id = await booking();
    const r = await editOrderAction(id, await input(id, { address: NEW_ADDRESS, deliveryTime: "10:00 AM", items: { [castle]: 1, [slide]: 1 } }));
    expect(r.ok).toBe(true);
    const f = new FormData();
    f.set("name", "Setup");
    f.set("amount", "25.00");
    expect((await addServiceAction(id, f)).ok).toBe(true);
    expect(await fieldRows(id)).toEqual([]);
    const h = await listOrderFieldHistory(id);
    const addr = h.find((e) => e.field === "deliveryAddress");
    expect(addr).toMatchObject({ from: ADDRESS, to: NEW_ADDRESS, by: ownerId, byName: "Dina Owner", via: "admin", source: "order.edited" });
    expect(addr?.at).toBeInstanceOf(Date);
    expect(h.find((e) => e.field === "items")).toMatchObject({ from: "1 x History Castle", to: "1 x History Castle, 1 x History Slide" });
    expect(h.some((e) => e.field === "deliveryTime")).toBe(false); // not kept while Off
  });

  it("On: changing the address shows the old and new address, who and when; only what today's log misses is written", async () => {
    await on(true);
    const id = await booking("2027-06-16");
    const r = await editOrderAction(id, await input(id, { address: NEW_ADDRESS, deliveryTime: "10:00 AM" }));
    expect(r.ok).toBe(true);
    // the delivery time is the only field "order.edited" does not keep
    expect(await fieldRows(id)).toEqual([{ field: "deliveryTime", from: null, to: "10:00 AM", by: ownerId, via: "admin" }]);
    const h = await listOrderFieldHistory(id);
    expect(h.find((e) => e.field === "deliveryAddress")).toMatchObject({ from: ADDRESS, to: NEW_ADDRESS, by: ownerId, byName: "Dina Owner", via: "admin" });
    expect(h.find((e) => e.field === "deliveryTime")).toMatchObject({ from: null, to: "10:00 AM", by: ownerId, byName: "Dina Owner", source: "order.field_changed" });
    // each field once, never twice
    expect(h.filter((e) => e.field === "deliveryAddress")).toHaveLength(1);
  });

  it("On: a service changes the total (one row); the address box keeps its own log (no row written)", async () => {
    await on(true);
    const id = await booking("2027-06-17");
    const [before] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    const f = new FormData();
    f.set("name", "Setup");
    f.set("amount", "25.00");
    expect((await addServiceAction(id, f)).ok).toBe(true);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(after.totalCents).toBeGreaterThan(before.totalCents!);
    expect(await fieldRows(id)).toEqual([{ field: "total", from: before.totalCents, to: after.totalCents, by: ownerId, via: "admin" }]);
    const d = new FormData();
    d.set("deliveryAddress", ADDRESS);
    d.set("notes", "Gate code 12");
    expect((await updateDetailsAction(id, d)).ok).toBe(true);
    expect(await fieldRows(id)).toHaveLength(1);
    expect((await listOrderFieldHistory(id)).find((e) => e.field === "notes")).toMatchObject({ from: null, to: "Gate code 12", source: "order.details" });
  });

  it("On: status changes read from the status history (who, from, to), never written again", async () => {
    await on(true);
    const id = await booking("2027-06-18");
    await setOrderStatus(id, "CANCELLED", {}, { reason: "Customer called", userId: ownerId });
    expect(await fieldRows(id)).toEqual([]);
    expect((await listOrderFieldHistory(id)).filter((e) => e.field === "status")).toMatchObject([{ from: "CONFIRMED", to: "CANCELLED", by: ownerId, via: "admin", source: "status_history" }]);
  });

  it("On: editOrderItems with a caller and moving for weather: the items and total are written, the dates come from the weather log", async () => {
    await on(true);
    const id = await booking("2027-06-21");
    const r = await editOrderItems(id, { items: [{ productId: castle, qty: 2 }], eventDate: "2027-06-21", pickupDate: "2027-06-22", history: { by: null, via: "phone" } });
    expect(r.ok).toBe(true);
    expect((await fieldRows(id)).find((x) => x.field === "items")).toEqual({ field: "items", from: "1 x History Castle", to: "2 x History Castle", by: null, via: "phone" });
    const moved = await moveForWeather(id, "2027-06-28", { userId: ownerId, name: "Dina Owner" });
    expect(moved.ok).toBe(true);
    expect((await fieldRows(id)).some((x) => x.field === "eventDate")).toBe(false);
    expect((await listOrderFieldHistory(id)).find((e) => e.field === "eventDate")).toMatchObject({ from: "2027-06-21", to: "2027-06-28", by: ownerId, source: "order.weather_moved" });
  });

  it("the rows are append-only (the audit log refuses a delete)", async () => {
    const [row] = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.field_changed")).limit(1);
    expect(row).toBeTruthy();
    await expect(db.delete(schema.auditLog).where(eq(schema.auditLog.id, row.id))).rejects.toThrow();
  });
});

describe("WF-12 the order page shows the field history (Admin, Dec 3, 2026)", () => {
  it("only while the switch is on, newest first, with who and from where", async () => {
    const { readFileSync } = await import("node:fs");
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain("if (!(await fh.fieldHistoryOn())) return null;");
    expect(page).toContain("data-field-history");
    expect(page).toContain("[...rows].reverse()");
  });
});
