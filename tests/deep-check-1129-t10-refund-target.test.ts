import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 3:00 AM, T10: an order keeps only its LAST payment's way and reference. Card $250 then
   cash $50: the Refund panel was hidden and "no card payment". Cash $200 then card $100: "Refund full" sent Sola $300 on
   the $100 charge. Deposit then balance by card: up to both amounts on the last charge. Now the refund goes to the
   latest card payment booked on the order, for at most its own amount. */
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
  const f = (async (_u: string, init: RequestInit) => (sent.push(JSON.parse(String(init.body))), new Response(JSON.stringify({ xResult: "A", xStatus: "Approved", xRefNum: `R${sent.length}` })))) as unknown as typeof fetch;
  return { f, sent };
};
const newOrder = async (total: number) =>
  (await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2027-01-20", pickupDate: "2027-01-21", subtotalCents: total, totalCents: total, holdExpiresAt: new Date(Date.now() + 3600_000) }).returning())[0];
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

beforeAll(() => {
  process.env.SOLA_API_KEY = "sola_sandbox_key";
  process.env.SOLA_REFUND_MODE = "sandbox";
});

describe("deep check Nov 29 T10", () => {
  it("card $250 then cash $50: the card payment can still be refunded (at most $250)", async () => {
    const o = await newOrder(30000);
    await markPaid(o.id, 25000, "sola", "111111");
    await markPaid(o.id, 5000, "cash");
    const t = await cardRefundTarget(await get(o.id));
    expect(t).toMatchObject({ provider: "sola", ref: "111111", leftCents: 25000 });
    const { f, sent } = sola();
    await refundOrder(o.id, "full", null, f);
    expect(sent[0]).toMatchObject({ xRefNum: "111111", xAmount: "250.00" });
  });
  it("cash $200 then card $100: 'Refund full' sends $100 on the $100 charge, never $300", async () => {
    const o = await newOrder(30000);
    await markPaid(o.id, 20000, "cash");
    await markPaid(o.id, 10000, "sola", "222222");
    const { f, sent } = sola();
    await refundOrder(o.id, "full", null, f);
    expect(sent[0]).toMatchObject({ xRefNum: "222222", xAmount: "100.00" });
    await expect(refundOrder(o.id, 5000, null, f)).rejects.toThrow(/At most \$0\.00/);
  });
  it("deposit $50 then balance $100 by card: at most $100 on the last charge", async () => {
    const o = await newOrder(15000);
    await markPaid(o.id, 5000, "sola", "333333");
    await markPaid(o.id, 10000, "sola", "444444");
    const t = await cardRefundTarget(await get(o.id));
    expect(t).toMatchObject({ ref: "444444", leftCents: 10000 });
  });
});
