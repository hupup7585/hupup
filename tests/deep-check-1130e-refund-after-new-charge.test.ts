import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 06:00 A16: a $200 charge refunded in full, then a new $200 charge on the same order: Refund went to the
   old, already refunded charge (Sola refuses it, so the new charge could not be refunded from Admin). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));

import { db, schema } from "@/lib/db";
import { markPaid } from "@/lib/orders";
import { cardRefundTarget, refundOrder } from "@/lib/refunds";
import { eq } from "drizzle-orm";

const sola = () => {
  const sent: Record<string, string>[] = [];
  const f = (async (_u: string, init: RequestInit) => (sent.push(JSON.parse(String(init.body))), new Response(JSON.stringify({ xResult: "A", xStatus: "Approved", xRefNum: `R${Math.random().toString(36).slice(2, 10)}` })))) as unknown as typeof fetch;
  return { f, sent };
};
const newOrder = async (total: number) =>
  (await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2027-01-20", pickupDate: "2027-01-21", subtotalCents: total, totalCents: total, holdExpiresAt: new Date(Date.now() + 3600_000) }).returning())[0];
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

beforeAll(() => {
  process.env.SOLA_API_KEY = "sola_sandbox_key";
  process.env.SOLA_REFUND_MODE = "sandbox";
});

describe("A16: refunds count against the charges made before them", () => {
  it("charge A refunded in full, then charge B: the next refund goes to B", async () => {
    const o = await newOrder(20000);
    await markPaid(o.id, 20000, "sola", "555001");
    const { f, sent } = sola();
    await refundOrder(o.id, "full", null, f);
    expect(sent[0]).toMatchObject({ xRefNum: "555001", xAmount: "200.00" });
    await db.update(schema.orders).set({ status: "PENDING_PAYMENT" }).where(eq(schema.orders.id, o.id));
    await markPaid(o.id, 20000, "sola", "555002");
    const t = await cardRefundTarget(await get(o.id));
    expect(t).toMatchObject({ provider: "sola", ref: "555002", leftCents: 20000 });
  });
  it("charge A $200, $100 refunded, then charge B $200: B first (up to $200), then A's $100", async () => {
    const o = await newOrder(40000);
    await markPaid(o.id, 20000, "sola", "556001");
    const { f } = sola();
    await refundOrder(o.id, 10000, null, f);
    await markPaid(o.id, 20000, "sola", "556002");
    expect(await cardRefundTarget(await get(o.id))).toMatchObject({ ref: "556002", leftCents: 20000 });
  });
  it("deposit then balance, then a refund (D8): still the latest charge first", async () => {
    const o = await newOrder(15000);
    await markPaid(o.id, 5000, "sola", "557001");
    await markPaid(o.id, 10000, "sola", "557002");
    const { f } = sola();
    await refundOrder(o.id, 10000, null, f);
    const g = await get(o.id);
    expect(g.refundedCents).toBe(10000);
    expect(await cardRefundTarget(g)).toMatchObject({ ref: "557001", leftCents: 5000 });
  });
});
