import { beforeAll, describe, expect, it, vi } from "vitest";

/* Main's plan, section 7 row 12 (WF-13, built by Admin as orderEditConflictCheckOn, default Off): "Two staff open the
   same order; the second save says 'changed by Leah at 3:04 PM' and nothing is overwritten." Setup copied from
   tests/wf-order-edit-conflict.test.ts; this adds the named staff member and the exact time. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner", name: "Owner" }), requireStaff: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async (address: string | null) => (!address ? { ok: false, reason: "no_address" } : { ok: true, zone: "Monroe", feeCents: 1500, kind: "area" }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createOrderWithItems, markPaid } from "@/lib/orders";
import { ensurePriced } from "@/lib/order-pricing";
import { editPrefill } from "@/lib/edit-order";
import { editOrderAction } from "@/app/admin/(app)/pos/edit-actions";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";

const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
let castle = 0;
let slide = 0;
let leah = 0;

beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret-that-is-long-enough-123";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Verify Castles", sortOrder: 1 }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Verify Castle", priceCents: 20000, quantity: 1, active: true }).returning())[0].id;
  slide = (await db.insert(schema.products).values({ categoryId: c.id, name: "Verify Slide", priceCents: 10000, quantity: 3, active: true }).returning())[0].id;
  leah = (await db.insert(schema.adminUsers).values({ name: "Leah", phone: "+18455550913", role: "secretary" }).returning())[0].id;
});

async function paidBooking(day: string) {
  const r = await createOrderWithItems({ items: [{ productId: castle, qty: 1 }], eventDate: day, channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 3600_000), customer: { name: "Verify Test", phone: "+18455556913", address: "12 Forest Road, Monroe, NY 10950" } });
  if (!r.ok) throw new Error(`setup: ${JSON.stringify(r)}`);
  expect(await ensurePriced(r.orderId)).toBe(true);
  const o = await get(r.orderId);
  await markPaid(o.id, o.totalCents!, "sola", "PV130001");
  return o.id;
}

describe("WF-13: the second save says who changed the order and when, and nothing is overwritten", () => {
  it("the switch starts Off (today: the last save wins)", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).orderEditConflictCheckOn).toBe(false);
  });
  it("On: I opened the order at 2:00 PM, Leah saved it at 3:04 PM; my save is refused with her name and the time", async () => {
    await saveSetting("orderEditConflictCheckOn" as never, true as never);
    // the booking is made before "I" open it (1:00 PM New York time), whatever the hour the tests run
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-03T18:00:00.000Z") });
    try {
      const id = await paidBooking("2027-06-29");
      vi.useRealTimers();
      const opened = (await editPrefill(id))!;
      const iOpened = "2026-12-03T19:00:00.000Z"; // 2:00 PM New York time
      const leahSaved = new Date("2026-12-03T20:04:00.000Z"); // 3:04 PM New York time
      await db.update(schema.orders).set({ notes: "Leah's change", updatedAt: leahSaved }).where(eq(schema.orders.id, id));
      await db.insert(schema.orderStatusHistory).values({ orderId: id, toStatus: "CONFIRMED", reason: "Order edited by Leah", userId: leah, at: leahSaved });
      const before = await get(id);
      const linesBefore = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id));

      const r = await editOrderAction(id, { date: opened.date, items: { [castle]: 1, [slide]: 2 }, ...opened.form, notes: "Mine", thuSun: opened.thuSun, loadedAt: iOpened });
      expect(r.ok).toBe(false);
      expect(r.message).toContain("Leah changed this order at Thu, Dec 3, 2026, 3:04 PM");
      expect(r.message).toContain("Nothing was changed.");

      const after = await get(id);
      expect(after.notes).toBe("Leah's change");
      expect(after.totalCents).toBe(before.totalCents);
      expect(after.paidCents).toBe(before.paidCents);
      const linesAfter = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id));
      expect(linesAfter.map((l) => [l.productId, l.qty])).toEqual(linesBefore.map((l) => [l.productId, l.qty]));
    } finally {
      vi.useRealTimers();
      await saveSetting("orderEditConflictCheckOn" as never, false as never);
    }
  });
});
