import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* New plan WF-4.4 (Website-First p.6, Dec 3, 2026): a conflict warning when another person changed the same order. Copied setup from edit-order.test.ts.
   Edit order (Abraham, Nov 30, 2026, 10:05 PM ET): an "Edit Order" button on every order opens New booking's first page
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
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: who.role, name: who.role === "owner" ? "Owner" : "Secretary" }), requireStaff: async () => ({ userId: null, role: who.role, name: "Owner" }) }));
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
import { balanceDueCents } from "@/lib/balance-due";
import { recordPaymentAction, sendPayLinkAction } from "@/app/admin/(app)/orders/actions";
import { editOrderAction } from "@/app/admin/(app)/pos/edit-actions";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";

const ADDRESS = "12 Forest Road, Monroe, NY 10950";
const DAY = "2027-06-15"; // a Tuesday, open
const OTHER_DAY = "2027-06-22"; // the next Tuesday
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
let castle = 0;
let slide = 0;
let n = 0;

beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret-that-is-long-enough-123"; // the signed payment link
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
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


describe("Edit Order: someone else changed the order meanwhile (WF-4.4)", () => {
  it("the switch is Off by default: the last save wins, as today", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).orderEditConflictCheckOn).toBe(false);
    const id = await paidBooking();
    const opened = (await editPrefill(id))!;
    expect(opened.loadedAt).toBeTruthy();
    await db.update(schema.orders).set({ notes: "Changed by someone else", updatedAt: new Date(Date.now() + 1000) }).where(eq(schema.orders.id, id));
    const r = await editOrderAction(id, { date: opened.date, items: opened.items, ...opened.form, notes: "Mine", thuSun: opened.thuSun, loadedAt: opened.loadedAt });
    expect(r.ok).toBe(true);
  });
  it("On: the second save is refused with who and when, and nothing is changed; after a reload it saves", async () => {
    await saveSetting("orderEditConflictCheckOn" as never, true as never);
    try {
      const id = await paidBooking([{ productId: castle, qty: 1 }], OTHER_DAY);
      const opened = (await editPrefill(id))!;
      // another staff member saves first
      const later = new Date(Date.now() + 2000);
      await db.update(schema.orders).set({ notes: "Their change", updatedAt: later }).where(eq(schema.orders.id, id));
      await db.insert(schema.orderStatusHistory).values({ orderId: id, toStatus: "CONFIRMED", reason: "Order edited by Secretary", at: later });
      const before = await get(id);
      const r = await editOrderAction(id, { date: opened.date, items: { [castle]: 1, [slide]: 1 }, ...opened.form, notes: "Mine", thuSun: opened.thuSun, loadedAt: opened.loadedAt });
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/^Not saved\. .* changed this order at .*after you opened it\. Nothing was changed\./);
      const after = await get(id);
      expect(after.notes).toBe("Their change");
      expect(after.totalCents).toBe(before.totalCents);
      expect((await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id))).length).toBe(1);
      // reload (a fresh prefill) and save again: it works, and a second save by the same person is not refused
      const again = (await editPrefill(id))!;
      const ok = await editOrderAction(id, { date: again.date, items: again.items, ...again.form, notes: "Mine", thuSun: again.thuSun, loadedAt: again.loadedAt });
      expect(ok.ok).toBe(true);
      expect(ok.loadedAt).toBeTruthy();
      const twice = await editOrderAction(id, { date: again.date, items: again.items, ...again.form, notes: "Mine again", thuSun: again.thuSun, loadedAt: ok.loadedAt });
      expect(twice.ok).toBe(true);
      expect((await get(id)).notes).toBe("Mine again");
    } finally {
      await saveSetting("orderEditConflictCheckOn" as never, false as never);
    }
  });
  it("Edit Order sends the time the order was opened, and keeps the new one after a save", () => {
    const f = readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8");
    expect(f).toContain("loadedAt: loadedAtRef.current");
    expect(f).toContain("loadedAtRef.current = r.loadedAt");
  });
});
