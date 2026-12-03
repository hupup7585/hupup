import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Books Spec (Abraham, Dec 3, 2026), rule 4, and the Additional Requirements, part 2 and security tests 3, 4 and 5:
 * every refund needs the Owner's approval of that exact refund. Staff only prepare a request; the Owner sees the eight
 * facts and approves once; a second approval refunds nothing; a failed refund is never retried by itself. Sandbox Sola
 * only; no real order is refunded.
 */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (to: string, subject: string) => (h.emails.push({ to, subject }), { sent: true }),
  sendSms: async () => ({ sent: false }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import * as RR from "@/lib/refund-requests";
import { BOOKS_OPTIONS } from "@/lib/books-options";

beforeAll(() => {
  process.env.ADMIN_EMAIL = "owner@example.com";
  process.env.SOLA_API_KEY = "sola_sandbox_key";
  process.env.SOLA_REFUND_MODE = "sandbox";
});

function sola(opts: { fail?: boolean } = {}) {
  const calls: { cmd: string; ref: string; amount?: string }[] = [];
  const f = (async (_u: string, init: RequestInit) => {
    const b = JSON.parse(String(init.body));
    calls.push({ cmd: b.xCommand, ref: b.xRefNum, amount: b.xAmount });
    if (opts.fail) return new Response(JSON.stringify({ xResult: "D", xStatus: "Declined", xError: "Declined" }));
    return new Response(JSON.stringify({ xResult: "A", xStatus: "Approved", xRefNum: `R${calls.length}${Math.random().toString(36).slice(2, 6)}` }));
  }) as unknown as typeof fetch;
  return { f, calls };
}

async function paidOrder(method: string, cents: number, ref: string | null, last4: string | null) {
  const [c] = await db.insert(schema.customers).values({ name: "Refund Test Family", phone: `+1845555${String(Math.floor(Math.random() * 9000) + 1000)}` }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", customerId: c.id, eventDate: "2026-12-20", pickupDate: "2026-12-21", subtotalCents: cents, totalCents: cents, paidCents: cents, paymentMethod: method, solaRefNum: ref, cardLast4: last4 }).returning();
  await db.insert(schema.bookEntries).values({ entryDate: "2026-12-01", kind: "income", category: "Bookings", amountCents: cents, rentalCents: cents, method, ref, orderId: o.id, source: "auto" });
  if (ref && last4) await db.insert(schema.auditLog).values({ action: "payment.approved", entityType: "order", entityId: String(o.id), after: { orders: [o.id], result: "approved", cardLast4: last4, solaRef: ref } });
  return o.id;
}
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const setMode = async (v: string) => {
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("booksRefundApproval", v);
};

describe("Books Spec rule 4: the Owner approves every refund", () => {
  it("the option is in Books Options with the rule-4 choice first (the default) and the Nov 30 rule second", () => {
    const o = BOOKS_OPTIONS.find((x) => x.key === "booksRefundApproval")!;
    expect(o.choices!.map((c) => c.value)).toEqual(["", "allowedSecretary"]);
    expect(o.choices![1].note).toMatch(/Owner only/);
  });

  it("default: the Owner refunds directly; anyone else must send a request", async () => {
    expect(await RR.refundApprovalMode()).toBe("owner");
    expect(await RR.mustRequest({ role: "owner" })).toBe(false);
    expect(await RR.mustRequest({ role: "secretary" })).toBe(true);
    expect(await RR.mustRequest({ role: "bookkeeper" })).toBe(true);
  });

  it("a request refunds nothing, shows the eight facts, and the Owner's one approval refunds the exact amount once", async () => {
    const id = await paidOrder("sola", 10000, "S-REQ-1", "4242");
    const before = h.emails.length;
    const req = await RR.requestRefund({ orderId: id, key: "card:S-REQ-1", cents: 2500, reason: "Rain", userId: 5 });
    expect((await order(id)).refundedCents).toBe(0);
    expect(h.emails.length).toBe(before + 1);
    expect(h.emails.at(-1)!.subject).toMatch(/^Refund request on order .*: \$25\.00$/);
    // the same payment cannot be asked twice while one waits
    await expect(RR.requestRefund({ orderId: id, key: "card:S-REQ-1", cents: 100, reason: "x", userId: 5 })).rejects.toThrow("already waiting");
    const f = (await RR.refundRequestFacts(req.id))!;
    expect(f).toMatchObject({ customer: "Refund Test Family", paidCents: 10000, earlierRefundsCents: 0, proposedCents: 2500, reason: "Rain", orderId: id });
    expect(f.payment).toContain("4242");
    expect(f.destination).toMatch(/same card ending 4242/);
    // only the Owner approves
    await expect(RR.approveRefundRequest(req.id, { role: "secretary", userId: 5 })).rejects.toThrow("Only the Owner");
    // a page showing another amount refunds nothing and leaves the request waiting
    const s1 = sola();
    await expect(RR.approveRefundRequest(req.id, { role: "owner", userId: 1 }, { fetcher: s1.f, amountCents: 9999 })).rejects.toThrow("does not match");
    expect(s1.calls).toEqual([]);
    const s2 = sola();
    await RR.approveRefundRequest(req.id, { role: "owner", userId: 1 }, { fetcher: s2.f, amountCents: 2500 });
    expect(s2.calls).toEqual([{ cmd: "cc:refund", ref: "S-REQ-1", amount: "25.00" }]);
    expect((await order(id)).refundedCents).toBe(2500);
    // a second approval (double click, second tab) refunds nothing
    const s3 = sola();
    await expect(RR.approveRefundRequest(req.id, { role: "owner", userId: 1 }, { fetcher: s3.f })).rejects.toThrow("already decided");
    expect(s3.calls).toEqual([]);
    expect((await order(id)).refundedCents).toBe(2500);
    const [row] = await db.select().from(schema.refundRequests).where(eq(schema.refundRequests.id, req.id));
    expect(row).toMatchObject({ status: "done", decidedBy: 1 });
    const audit = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(id)));
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["refund.requested", "refund.request_approved"]));
  });

  it("never more than is left on the payment", async () => {
    const id = await paidOrder("sola", 5000, "S-REQ-2", "1111");
    await expect(RR.requestRefund({ orderId: id, key: "card:S-REQ-2", cents: 5001, reason: "x", userId: 5 })).rejects.toThrow("At most $50.00");
  });

  it("a failed refund stays failed (no retry by itself); declining refunds nothing", async () => {
    const id = await paidOrder("sola", 4000, "S-REQ-3", "2222");
    const req = await RR.requestRefund({ orderId: id, key: "card:S-REQ-3", cents: 1000, reason: "x", userId: 5 });
    const s1 = sola({ fail: true });
    await expect(RR.approveRefundRequest(req.id, { role: "owner", userId: 1 }, { fetcher: s1.f })).rejects.toThrow("Not refunded");
    expect(s1.calls.length).toBe(1);
    const [row] = await db.select().from(schema.refundRequests).where(eq(schema.refundRequests.id, req.id));
    expect(row.status).toBe("failed");
    await expect(RR.approveRefundRequest(req.id, { role: "owner", userId: 1 }, { fetcher: sola().f })).rejects.toThrow("already decided");
    await RR.declineRefundRequest(req.id, { role: "owner", userId: 1 }, "Customer took a credit");
    const [d] = await db.select().from(schema.refundRequests).where(eq(schema.refundRequests.id, req.id));
    expect(d).toMatchObject({ status: "declined", decisionNote: "Customer took a credit" });
    expect((await order(id)).refundedCents).toBe(0);
  });

  it("cash: the request is held, and the Owner's approval records it", async () => {
    const id = await paidOrder("cash", 3000, null, null);
    const [e] = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id));
    const req = await RR.requestRefund({ orderId: id, key: `cash:${e.id}`, cents: 1000, reason: "Short visit", userId: 5 });
    expect((await RR.refundRequestFacts(req.id))!.destination).toMatch(/^Cash/);
    await RR.approveRefundRequest(req.id, { role: "owner", userId: 1 });
    expect((await order(id)).refundedCents).toBe(1000);
  });

  it("the Nov 30 rule, when the Owner chooses it: an allowed Secretary refunds directly", async () => {
    await setMode("allowedSecretary");
    expect(await RR.mustRequest({ role: "secretary" })).toBe(false);
    await setMode("");
    expect(await RR.mustRequest({ role: "secretary" })).toBe(true);
  });

  it("no bypass: every Admin refund path checks the rule before any money moves (security test 5)", () => {
    const stripe = readFileSync("src/app/admin/(app)/orders/[id]/stripe-actions.ts", "utf8");
    const cancel = readFileSync("src/app/admin/(app)/orders/[id]/cancel-refund-actions.ts", "utf8");
    // the Refund box: a request first, before refundPayment
    expect(stripe.indexOf("RR.mustRequest(s)")).toBeGreaterThan(-1);
    expect(stripe.indexOf("RR.mustRequest(s)")).toBeLessThan(stripe.indexOf("await refundPayment("));
    // the phone refund: Owner's own role, not a section opened to someone else
    expect(stripe.indexOf('s.role !== "owner"')).toBeLessThan(stripe.indexOf("await refundOrder("));
    // the cancel question: a request first, before confirmRefundOffer
    expect(cancel.indexOf("RR.mustRequest(s)")).toBeLessThan(cancel.indexOf("await confirmRefundOffer("));
    // no API route, webhook or job calls a refund
    const { execSync } = require("node:child_process") as typeof import("node:child_process");
    const callers = execSync(`grep -rlE "refundOrder\\(|refundPayment\\(|confirmRefundOffer\\(|approveRefundRequest\\(" src --include=*.ts --include=*.tsx`, { encoding: "utf8" }).trim().split("\n").sort();
    expect(callers).toEqual([
      "src/app/admin/(app)/bookkeeping/actions.ts",
      "src/app/admin/(app)/orders/[id]/cancel-refund-actions.ts",
      "src/app/admin/(app)/orders/[id]/stripe-actions.ts",
      "src/lib/cancel-refund.ts",
      "src/lib/refund-anytime.ts",
      "src/lib/refund-requests.ts",
      "src/lib/refunds.ts",
    ]);
  });
});
