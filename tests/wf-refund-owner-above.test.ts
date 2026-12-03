import { beforeAll, describe, expect, it, vi } from "vitest";

/* Phase plan item 4 (Website-First p7, approved Dec 3, 2026): "Refunds Above This Amount: Owner Only". Empty (the
   default) = no amount limit, as today. With an amount, a refund above it by anyone but the Owner is refused before the
   card company is asked, and its reserved row is marked failed (never counted as money given back). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { markPaid } from "@/lib/orders";
import { refundOrder, refundOwnerAboveCents } from "@/lib/refunds";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";

const sola = () => {
  const sent: Record<string, string>[] = [];
  const f = (async (_u: string, init: RequestInit) => (sent.push(JSON.parse(String(init.body))), new Response(JSON.stringify({ xResult: "A", xStatus: "Approved", xRefNum: `R${sent.length}${Math.random()}` })))) as unknown as typeof fetch;
  return { f, sent };
};
const paidOrder = async (cents: number, ref: string) => {
  const o = (await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2027-01-20", pickupDate: "2027-01-21", subtotalCents: cents, totalCents: cents, holdExpiresAt: new Date(Date.now() + 3600_000) }).returning())[0];
  await markPaid(o.id, cents, "sola", ref);
  return o.id;
};

let sec = 0;
let owner = 0;
beforeAll(async () => {
  process.env.SOLA_API_KEY = "sola_sandbox_key";
  process.env.SOLA_REFUND_MODE = "sandbox";
  sec = (await db.insert(schema.adminUsers).values({ name: "Office One", phone: "+18457770301", role: "secretary", active: true }).returning())[0].id;
  owner = (await db.insert(schema.adminUsers).values({ name: "Owner One", phone: "+18457770302", role: "owner", active: true }).returning())[0].id;
});

describe("Refunds Above This Amount: Owner Only", () => {
  it("reads dollars; empty or unclear = no limit (the default, today)", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).refundOwnerAboveDollars).toBe("");
    expect(refundOwnerAboveCents({})).toBeNull();
    expect(refundOwnerAboveCents({ refundOwnerAboveDollars: "" })).toBeNull();
    expect(refundOwnerAboveCents({ refundOwnerAboveDollars: "abc" })).toBeNull();
    expect(refundOwnerAboveCents({ refundOwnerAboveDollars: "250" })).toBe(25000);
    expect(refundOwnerAboveCents({ refundOwnerAboveDollars: " 499.50 " })).toBe(49950);
  });

  it("with no limit (today) a Secretary's refund of any size goes ahead", async () => {
    const id = await paidOrder(90000, "BIG001");
    const { f, sent } = sola();
    await refundOrder(id, "full", sec, f);
    expect(sent).toHaveLength(1);
  });

  it("with $250: a Secretary above it is refused before Sola is asked; at or below it goes ahead; the Owner always can", async () => {
    await saveSetting("refundOwnerAboveDollars" as never, "250" as never);
    try {
      const id = await paidOrder(60000, "BIG002");
      const { f, sent } = sola();
      await expect(refundOrder(id, 30000, sec, f)).rejects.toThrow("Refunds above $250.00 are for the Owner only (Admin setting). Nothing was refunded.");
      expect(sent).toHaveLength(0);
      const rows = await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.orderId, id));
      expect(rows.map((r) => r.status)).toEqual(["failed"]);
      const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
      expect(o.refundedCents).toBe(0);

      await refundOrder(id, 25000, sec, f); // exactly the limit: allowed
      expect(sent).toHaveLength(1);
      // audit: counted per order, so the rest cannot be split into small refunds under the amount
      await expect(refundOrder(id, 100, sec, f)).rejects.toThrow("Refunds above $250.00 on one order are for the Owner only (Admin setting); $250.00 was already refunded on this order. Nothing was refunded.");
      expect(sent).toHaveLength(1);
      await refundOrder(id, 30000, owner, f); // the Owner's staff login
      expect(sent).toHaveLength(2);
      const id2 = await paidOrder(40000, "BIG003");
      await refundOrder(id2, "full", null, f); // the Owner's own sign-in
      expect(sent).toHaveLength(3);
    } finally {
      await saveSetting("refundOwnerAboveDollars" as never, "" as never);
    }
  });

  it("with $250: a cash refund above it by a Secretary is refused too (nothing recorded); the Owner may", async () => {
    const { refundPayment, refundablePayments } = await import("@/lib/refund-anytime");
    await saveSetting("refundOwnerAboveDollars" as never, "250" as never);
    try {
      const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-02-20", pickupDate: "2027-02-21", subtotalCents: 50000, totalCents: 50000, paidCents: 50000, paymentMethod: "cash" }).returning();
      await db.insert(schema.bookEntries).values({ entryDate: "2026-12-01", kind: "income", category: "Bookings", amountCents: 50000, rentalCents: 50000, method: "cash", orderId: o.id, source: "auto" });
      const [p] = await refundablePayments(o.id);
      await expect(refundPayment({ orderId: o.id, key: p.key, cents: 30000, reason: "too much", userId: sec })).rejects.toThrow("Refunds above $250.00 are for the Owner only");
      expect(await db.select().from(schema.orderRefunds).where(eq(schema.orderRefunds.orderId, o.id))).toHaveLength(0);
      await refundPayment({ orderId: o.id, key: p.key, cents: 30000, reason: "Owner gave it back", userId: owner });
      const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
      expect(after.refundedCents).toBe(30000);
    } finally {
      await saveSetting("refundOwnerAboveDollars" as never, "" as never);
    }
  });
});
