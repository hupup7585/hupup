import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check 08:58 (money), T10 follow-up: the refund always goes to the LATEST card payment, and its cap is that
   payment's full amount, never reduced by refunds already sent to it. Deposit $50 (ref A) + balance $100 (ref B):
   after $100 back on B, the next refund asks Sola for $50 more on B (already fully refunded; Sola refuses) and the
   $50 deposit on A can never be refunded from Admin. After $30 on B, "full" asks $100 on B (only $70 left on it). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));

import { db, schema } from "@/lib/db";
import { markPaid } from "@/lib/orders";
import { refundOrder } from "@/lib/refunds";

const sola = () => {
  const sent: Record<string, string>[] = [];
  const f = (async (_u: string, init: RequestInit) => (sent.push(JSON.parse(String(init.body))), new Response(JSON.stringify({ xResult: "A", xStatus: "Approved", xRefNum: `R${sent.length}${Math.random()}` })))) as unknown as typeof fetch;
  return { f, sent };
};
const newOrder = async (total: number) =>
  (await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2027-01-20", pickupDate: "2027-01-21", subtotalCents: total, totalCents: total, holdExpiresAt: new Date(Date.now() + 3600_000) }).returning())[0];

beforeAll(() => {
  process.env.SOLA_API_KEY = "sola_sandbox_key";
  process.env.SOLA_REFUND_MODE = "sandbox";
});

describe("tmp dc0858 money: refund target after a first refund", () => {
  it("deposit + balance by card: the second refund goes to the deposit charge, not again to the refunded balance charge", async () => {
    const o = await newOrder(15000);
    await markPaid(o.id, 5000, "sola", "DEP111");
    await markPaid(o.id, 10000, "sola", "BAL222");
    const { f, sent } = sola();
    await refundOrder(o.id, "full", null, f);
    expect(sent[0]).toMatchObject({ xRefNum: "BAL222", xAmount: "100.00" });
    await refundOrder(o.id, "full", null, f).catch(() => null);
    expect(sent[1]?.xRefNum).toBe("DEP111"); // before the fix: BAL222 again ($50 on a charge with $0 left)
  });
  it("a partial refund lowers what is left on that charge", async () => {
    const o = await newOrder(15000);
    await markPaid(o.id, 5000, "sola", "DEP333");
    await markPaid(o.id, 10000, "sola", "BAL444");
    const { f, sent } = sola();
    await refundOrder(o.id, 3000, null, f);
    await refundOrder(o.id, "full", null, f).catch(() => null);
    expect(sent[1]).toMatchObject({ xRefNum: "BAL444", xAmount: "70.00" }); // before the fix: $100.00 on BAL444
  });
});
