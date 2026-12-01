import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Edit order (Abraham, Nov 30, 2026, 10:05 PM ET): an "Edit Order" button on every order opens New booking's first page
   filled in with the order; saving changes THIS order (same number), checks the stock without the order's own units,
   reprices it, and only asks for the difference: added items are charged (with their tax / delivery change) never the
   whole total again; a lower total is never refunded by itself (the refund question is shown). Every edit is in the
   order's history and the audit log. */
const who = vi.hoisted(() => ({ role: "owner" as string }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: who.role, name: who.role === "owner" ? "Owner" : "Secretary" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async (address: string | null) => (!address ? { ok: false, reason: "no_address" } : /monroe/i.test(address) ? { ok: true, zone: "Monroe", feeCents: 1500, kind: "area" } : { ok: false, reason: "outside" }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createOrderWithItems, markPaid, orderNumber } from "@/lib/orders";
import { ensurePriced } from "@/lib/order-pricing";
import { canEditOrder, editPrefill } from "@/lib/edit-order";
import { editOrderAction } from "@/app/admin/(app)/pos/edit-actions";

const ADDRESS = "12 Forest Road, Monroe, NY 10950";
const DAY = "2027-06-15"; // a Tuesday, open
const OTHER_DAY = "2027-06-22"; // the next Tuesday
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
let castle = 0;
let slide = 0;
let n = 0;

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Edit Test Castles", sortOrder: 1 }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Edit Castle", priceCents: 20000, quantity: 1, active: true }).returning())[0].id;
  slide = (await db.insert(schema.products).values({ categoryId: c.id, name: "Edit Slide", priceCents: 10000, quantity: 3, active: true }).returning())[0].id;
});

/** A test booking: one castle on DAY, priced, paid in full by card (Sola). */
async function paidBooking(items: { productId: number; qty: number }[] = [{ productId: castle, qty: 1 }], day = DAY) {
  n++;
  const r = await createOrderWithItems({ items, eventDate: day, channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 3600_000), customer: { name: "Edit Test", phone: `+1845555${String(6000 + n)}`, address: ADDRESS } });
  if (!r.ok) throw new Error(`setup: ${JSON.stringify(r)}`);
  expect(await ensurePriced(r.orderId)).toBe(true);
  const o = await get(r.orderId);
  await markPaid(o.id, o.totalCents!, "sola", `ED${n}0001`);
  expect((await get(o.id)).status).toBe("CONFIRMED");
  return o.id;
}
const input = async (id: number, change: Partial<Parameters<typeof editOrderAction>[1]> = {}) => {
  const p = (await editPrefill(id))!;
  return { date: p.date, items: p.items, ...p.form, thuSun: p.thuSun, ...change };
};

describe("Edit Order", () => {
  it("adding an item asks only for the difference (the item and its tax), same order number, nothing charged by itself", async () => {
    const id = await paidBooking();
    const before = await get(id);
    const r = await editOrderAction(id, await input(id, { items: { [castle]: 1, [slide]: 1 } }));
    expect(r.ok).toBe(true);
    expect(r.orderId).toBe(id);
    expect(r.message).toBe(`Saved order number ${orderNumber(id)}.`);
    const after = await get(id);
    expect(after.totalCents! - before.totalCents!).toBeGreaterThan(10000); // the slide plus its sales tax
    expect(r.chargeCents).toBe(after.totalCents! - before.totalCents!);
    expect(r.chargeCents).toBeLessThan(after.totalCents!); // never the whole total again
    expect(after.paidCents).toBe(before.paidCents); // nothing charged by itself
    expect((await db.select().from(schema.orders)).filter((o) => o.customerId === before.customerId)).toHaveLength(1); // no new order
    const lines = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id));
    expect(lines.map((l) => [l.productId, l.qty]).sort()).toEqual([[castle, 1], [slide, 1]].sort());
  });

  it("an edit with no money change (notes only) asks for nothing", async () => {
    const id = await paidBooking([{ productId: slide, qty: 1 }]);
    const before = await get(id);
    const r = await editOrderAction(id, await input(id, { notes: "Back door, ring twice." }));
    expect(r).toMatchObject({ ok: true, chargeCents: 0, refundCents: 0 });
    const after = await get(id);
    expect([after.totalCents, after.paidCents, after.notes]).toEqual([before.totalCents, before.paidCents, "Back door, ring twice."]);
  });

  it("the order's own units never block it (the only castle, kept on the same day)", async () => {
    const id = await paidBooking([{ productId: castle, qty: 1 }], "2027-06-29");
    const r = await editOrderAction(id, await input(id, { notes: "Same castle." }));
    expect(r.ok).toBe(true);
  });

  it("removing an item: no refund by itself, the refund question is shown", async () => {
    const id = await paidBooking([{ productId: slide, qty: 2 }], "2027-07-06");
    const before = await get(id);
    const r = await editOrderAction(id, await input(id, { items: { [slide]: 1 } }));
    expect(r.ok).toBe(true);
    const after = await get(id);
    expect(r.chargeCents).toBe(0);
    expect(r.refundCents).toBe(before.totalCents! - after.totalCents!);
    expect(r.refundQuestion).toBe(`Refund $${(r.refundCents! / 100).toFixed(2)} to the card on file? This cannot be undone.`);
    expect(after.refundedCents).toBe(0);
    expect(await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.orderId, id))).toHaveLength(0);
  });

  it("a stock conflict is blocked and the order stays exactly as it was", async () => {
    await paidBooking([{ productId: castle, qty: 1 }], OTHER_DAY); // the only castle is taken on OTHER_DAY
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-07-13");
    const before = await get(id);
    const r = await editOrderAction(id, await input(id, { date: OTHER_DAY, items: { [castle]: 1 } }));
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/^Not saved\. Not enough units available/);
    const after = await get(id);
    expect([after.eventDate, after.totalCents]).toEqual([before.eventDate, before.totalCents]);
    const lines = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id));
    expect(lines.map((l) => [l.productId, l.qty])).toEqual([[slide, 1]]);
  });

  it("every edit is in the order's history and the audit log (who, what changed, amount due)", async () => {
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-07-20");
    await editOrderAction(id, await input(id, { items: { [slide]: 2 } }));
    const hist = await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, id));
    const line = hist.find((h) => h.reason?.startsWith("Order edited by Owner:"));
    expect(line?.reason).toMatch(/Edit Slide 1 → 2/);
    expect(line?.reason).toMatch(/due for the added items/);
    const log = (await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(id)))).find((l) => l.action === "order.edited");
    expect((log?.after as { chargeCents: number }).chargeCents).toBeGreaterThan(0);
  });

  it("who may edit: Owner and Secretary; never a cancelled, delivered or picked-up order", async () => {
    expect(canEditOrder("owner", "CONFIRMED")).toBe(true);
    expect(canEditOrder("secretary", "PENDING_PAYMENT")).toBe(true);
    expect(canEditOrder("delivery", "CONFIRMED")).toBe(false);
    for (const s of ["CANCELLED", "DELIVERED", "PICKED_UP"]) expect(canEditOrder("owner", s)).toBe(false);
    const id = await paidBooking([{ productId: slide, qty: 1 }], "2027-07-27");
    await db.update(schema.orders).set({ status: "DELIVERED" }).where(eq(schema.orders.id, id));
    expect((await editOrderAction(id, await input(id))).ok).toBe(false);
    who.role = "secretary";
    const id2 = await paidBooking([{ productId: slide, qty: 1 }], "2027-08-03");
    expect((await editOrderAction(id2, await input(id2, { notes: "By the Secretary" }))).ok).toBe(true);
    who.role = "owner";
  });
});

describe("Edit Order button and page", () => {
  it("the order page shows Edit Order (Title Case) to Owner and Secretary only on editable orders, opening New booking", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain("canEditOrder(staff.role, o.status)");
    expect(page).toContain(">Edit Order</Link>");
    expect(page).toContain("/admin/pos?edit=${o.id}");
    const pos = readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8");
    expect(pos).toContain("editPrefill(");
  });
});

describe("Edit Order on Shabbos", () => {
  it("is refused like a new booking while booking is closed", async () => {
    const clock = await import("@/lib/clock");
    const spy = vi.spyOn(clock, "calendarNow").mockReturnValue(new Date("2026-12-05T17:00:00Z")); // Saturday noon ET
    const r = await editOrderAction(1, { date: DAY, items: {}, name: "x", phone: "", email: "", address: "", deliveryTime: "", notes: "" });
    spy.mockRestore();
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/^Booking is closed on Shabbos\. It opens again after Shabbos\.$/);
  });
});
