import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Books Spec P0-1 (Dec 3, 2026), Payments' part: refundOrder calls Books' Money Guard right before the card company is
 * asked. Off (today): nothing changes. On: anyone but the Owner is stopped, nothing is sent to the card company, and
 * the reserved refund row is marked failed so it never counts as money taken. Sandbox only.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));

import { eq } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { refundOrder, refundsFor } from "@/lib/refunds";
import { saveSetting } from "@/lib/settings";

const sola = (reply: Record<string, string>) => {
  const sent: Record<string, string>[] = [];
  const f = (async (_u: string, init: RequestInit) => (sent.push(JSON.parse(String(init.body))), new Response(JSON.stringify(reply)))) as unknown as typeof fetch;
  return { f, sent };
};
async function user(role: string) {
  const [u] = await db.insert(schema.adminUsers).values({ name: `${role} user`, phone: `+1845${String(Math.floor(Math.random() * 9e6) + 1e6)}`, role: role as never, active: true, username: `${role}${Math.random().toString(36).slice(2, 8)}` } as never).returning();
  return u.id;
}
let oid = 0;
const order = async () => (await db.select().from(schema.orders).where(eq(schema.orders.id, oid)))[0];

beforeAll(async () => {
  process.env.SOLA_API_KEY = "sola_sandbox_key";
  process.env.SOLA_REFUND_MODE = "sandbox";
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2026-12-20", pickupDate: "2026-12-21", subtotalCents: 10000, totalCents: 10000, paidCents: 10000, paymentMethod: "sola", solaRefNum: "5550001" }).returning();
  oid = o.id;
});

describe("Payments: refundOrder calls Books' Money Guard", () => {
  it("Off (today): a staff refund goes through as before", async () => {
    const { f, sent } = sola({ xResult: "A", xStatus: "Approved", xRefNum: "900001" });
    await refundOrder(oid, 1000, await user("secretary"), f);
    expect(sent.length).toBe(1);
    expect((await order()).refundedCents).toBe(1000);
  });

  it("On: a Secretary or a job is stopped before the card company; the row is failed and nothing counts as refunded", async () => {
    await saveSetting("booksMoneyGuard", "on");
    const { f, sent } = sola({ xResult: "A", xStatus: "Approved", xRefNum: "900002" });
    await expect(refundOrder(oid, 1000, await user("secretary"), f)).rejects.toThrow("Stopped: only the Owner can approve this. Nothing was refunded.");
    await expect(refundOrder(oid, 1000, null, f)).rejects.toThrow("no person approved it");
    expect(sent.length).toBe(0);
    expect((await order()).refundedCents).toBe(1000);
    const rows = await refundsFor(oid);
    expect(rows.filter((r) => r.status === "failed").length).toBe(2);
    // the failed rows do not hold the money: the full rest can still be refunded by the Owner
    const owner = await user("owner");
    await refundOrder(oid, "full", owner, f);
    expect(sent.length).toBe(1);
    expect((await order()).refundedCents).toBe(10000);
    await saveSetting("booksMoneyGuard", "");
  });

  it("On: an approval number must be the exact approved request (order and amount); the right one refunds", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2026-12-22", pickupDate: "2026-12-23", subtotalCents: 8000, totalCents: 8000, paidCents: 8000, paymentMethod: "sola", solaRefNum: "5550002" }).returning();
    const owner = await user("owner");
    await saveSetting("booksMoneyGuard", "on");
    const { f, sent } = sola({ xResult: "A", xStatus: "Approved", xRefNum: "900010" });
    await expect(refundOrder(o.id, 2000, owner, f, { approvalId: 987654 })).rejects.toThrow("missing or already used");
    const [req] = await db.insert(schema.refundRequests).values({ orderId: o.id, paymentKey: "card:5550002", amountCents: 2000, reason: "x", status: "approving" }).returning();
    await expect(refundOrder(o.id, 1500, owner, f, { approvalId: req.id })).rejects.toThrow("different order or amount");
    expect(sent.length).toBe(0);
    await refundOrder(o.id, 2000, owner, f, { approvalId: req.id });
    expect(sent.length).toBe(1);
    await saveSetting("booksMoneyGuard", "");
  });

  it("Books' approve flow passes its request number down to the guard", () => {
    expect(readFileSync("src/lib/refund-requests.ts", "utf8")).toMatch(/refundPayment\(\{[^}]*approvalId: claimed\.id/);
    expect(readFileSync("src/lib/refund-anytime.ts", "utf8")).toMatch(/refundOrder\([^)]*approvalId: input\.approvalId/);
  });

  it("the call sits after the reservation and before any card company request", () => {
    const src = readFileSync("src/lib/refunds.ts", "utf8");
    const body = src.slice(src.indexOf("export async function refundOrder"));
    const guard = body.indexOf("requireMoneyApproval(\"refund\"");
    expect(guard).toBeGreaterThan(body.indexOf("const amount = reserved.amount;"));
    expect(guard).toBeLessThan(body.search(/solaRefund|stripeRefund|fetcher\s*\?\?|fetch\(/));
  });
});
