import { describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 2:58 PM, V26: two callers paying the same amount at the same moment both get the same two
   unclear Sola charges (R1, R2). When caller A's order is paid with R1, R2 was voided too, though it may be caller B's
   own payment (B's order still unpaid, B's phone payment gone). A charge still unclear on another unpaid order is now
   left alone, and the Owner's email says why. A charge only this order had is voided as before. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { voidUnclearAfterPaid } from "@/lib/sola-phonepay";

const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
const order = async (date: string) => (await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: date, pickupDate: date, subtotalCents: 15000, totalCents: 15000 }).returning())[0];

describe("V26 unclear charges shared by two callers", () => {
  it("A paid with R1: R2 (still unclear on B's order) is left alone; R3 (only A's) is voided", async () => {
    process.env.SOLA_API_KEY = "test";
    const a = await order("2027-03-01");
    const b = await order("2027-03-02");
    const at = new Date(Date.now() - 4 * 60_000);
    await db.insert(schema.phonepayAttempts).values({ orderId: a.id, callSid: "CAa", amountCents: 15000, startedAt: at, result: "unclear", unclearRefs: "R1,R2,R3" });
    await db.insert(schema.phonepayAttempts).values({ orderId: b.id, callSid: "CAb", amountCents: 15000, startedAt: at, result: "unclear", unclearRefs: "R1,R2" });
    const approved = ["R1", "R2", "R3"].map((r) => ({ xRefNum: r, xAmount: "150.00", xEnteredDate: eastern(new Date(Date.now() - 3 * 60_000)), xResponseResult: "Approved" }));
    const voids: string[] = [];
    const fetcher = (async (_u: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      if (body.xCommand === "cc:void" || body.xCommand === "cc:voidrefund") return voids.push(body.xRefNum), new Response(JSON.stringify({ xResult: "A" }));
      return new Response(JSON.stringify({ xResult: "S", xReportData: approved }));
    }) as unknown as typeof fetch;
    const mails: string[] = [];
    await voidUnclearAfterPaid(a.id, "R1", async (_s, t) => void mails.push(t), fetcher);
    expect(voids).toEqual(["R3"]);
    expect(mails[0]).toMatch(/R2: also unclear on order #\d+/);
  });
});
