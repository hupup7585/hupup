import { describe, expect, it, vi } from "vitest";

/*
 * Books Spec (Abraham, Dec 3, 2026): P0-1 the money guard (Off to start; when on, stops any refund or charge the Owner
 * did not approve; jobs and webhooks always stopped; an approved request must match), and P1-33/P1-34 deposits held for
 * future events (Off to start; needs the accountant's tick; a view only, no entry changed).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireMoneyApproval, moneyGuardOn } from "@/lib/money-approval";
import { depositRule, earnedView, heldDeposits } from "@/lib/books-deposits-held";
import { saveSetting } from "@/lib/settings";
import { BOOKS_OPTIONS } from "@/lib/books-options";

async function user(role: string, active = true) {
  const [u] = await db.insert(schema.adminUsers).values({ name: `${role} user`, phone: `+1845${String(Math.floor(Math.random() * 9e6) + 1e6)}`, role: role as never, active, username: `${role}${Math.random().toString(36).slice(2, 7)}` }).returning();
  return u.id;
}
async function order(eventDate: string, status = "CONFIRMED") {
  const [o] = await db.insert(schema.orders).values({ status: status as never, channel: "PHONE", eventDate, pickupDate: eventDate, subtotalCents: 10000, totalCents: 10000, paidCents: 10000 }).returning();
  return o.id;
}

describe("Books Spec P0-1: money guard", () => {
  it("Off to start: does nothing", async () => {
    expect(BOOKS_OPTIONS.find((x) => x.key === "booksMoneyGuard")!.choices!.map((c) => c.value)).toEqual(["", "on"]);
    expect(await moneyGuardOn()).toBe(false);
    await expect(requireMoneyApproval("refund", { orderId: 1, amountCents: 100, userId: null })).resolves.toBeUndefined();
  });

  it("on: a job or webhook (no person), a Secretary or an inactive Owner is stopped and logged; the Owner passes", async () => {
    await saveSetting("booksMoneyGuard", "on");
    const o = await order("2026-12-20");
    await expect(requireMoneyApproval("refund", { orderId: o, amountCents: 500, userId: null })).rejects.toThrow("Stopped: only the Owner can approve this, and no person approved it. Nothing was refunded.");
    await expect(requireMoneyApproval("charge", { orderId: o, amountCents: 500, userId: await user("secretary") })).rejects.toThrow("Nothing was charged.");
    await expect(requireMoneyApproval("refund", { orderId: o, amountCents: 500, userId: await user("owner", false) })).rejects.toThrow("only the Owner");
    await expect(requireMoneyApproval("refund", { orderId: o, amountCents: 0, userId: await user("owner") })).rejects.toThrow("amount");
    await expect(requireMoneyApproval("refund", { orderId: o, amountCents: 500, userId: await user("owner") })).resolves.toBeUndefined();
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "money.guard_stopped"));
    expect(log.length).toBe(4);
  });

  it("on: an approval number must be an approved request being refunded now, same order and amount", async () => {
    const owner = await user("owner");
    const o = await order("2026-12-21");
    const [r] = await db.insert(schema.refundRequests).values({ orderId: o, paymentKey: "card:X", amountCents: 700, reason: "x", status: "pending" }).returning();
    await expect(requireMoneyApproval("refund", { orderId: o, amountCents: 700, userId: owner, approvalId: r.id })).rejects.toThrow("missing or already used");
    await db.update(schema.refundRequests).set({ status: "approving" }).where(eq(schema.refundRequests.id, r.id));
    await expect(requireMoneyApproval("refund", { orderId: o, amountCents: 800, userId: owner, approvalId: r.id })).rejects.toThrow("different order or amount");
    await expect(requireMoneyApproval("charge", { orderId: o, amountCents: 700, userId: owner, approvalId: r.id })).rejects.toThrow("not for this action");
    await expect(requireMoneyApproval("refund", { orderId: o, amountCents: 700, userId: owner, approvalId: r.id })).resolves.toBeUndefined();
    await db.update(schema.refundRequests).set({ status: "done" }).where(eq(schema.refundRequests.id, r.id));
    await expect(requireMoneyApproval("refund", { orderId: o, amountCents: 700, userId: owner, approvalId: r.id })).rejects.toThrow("already used");
    await saveSetting("booksMoneyGuard", "");
  });
});

describe("Books Spec P1-33, P1-34: deposits held for future events", () => {
  it("Off to start, and needs the accountant's tick", async () => {
    expect(BOOKS_OPTIONS.find((x) => x.key === "booksDepositRecognition")!.choices!.map((c) => c.value)).toEqual(["", "eventDay", "eventDone"]);
    expect(await depositRule()).toBe("");
    expect(await heldDeposits("2026-12-31")).toBeNull();
    await saveSetting("booksDepositRecognition", "eventDay");
    expect(await depositRule()).toBe("");
    await saveSetting("booksOptionsAccountantOk", "booksDepositRecognition");
    expect(await depositRule()).toBe("eventDay");
  });

  it("held until the event day; earned = received + held at the start - held at the end; entries unchanged", async () => {
    const future = await order("2027-01-15");
    const past = await order("2026-11-10");
    const cancelled = await order("2027-02-01", "CANCELLED");
    const pay = (orderId: number, date: string, cents: number, tax = 0) => db.insert(schema.bookEntries).values({ entryDate: date, kind: "income", category: "Bookings", amountCents: cents, taxCents: tax, method: "check", orderId });
    await pay(future, "2026-11-20", 10813, 813); // $100 rental + tax
    await pay(past, "2026-11-01", 5000);
    await pay(cancelled, "2026-11-25", 3000);
    const before = await db.select().from(schema.bookEntries);
    const h = (await heldDeposits("2026-11-30"))!;
    expect(h.rows.map((r) => [r.orderId, r.heldCents])).toEqual([[future, 10000], [cancelled, 3000]]);
    expect(h.rows[1].flag).toMatch(/^Cancelled: the Owner decides/);
    expect(h.totalCents).toBe(13000);
    const v = (await earnedView("2026-11-01", "2026-11-30"))!;
    expect(v).toMatchObject({ receivedCents: 18000, heldAtStartCents: 0, heldAtEndCents: 13000, earnedCents: 5000 });
    // January: the future event's money is earned on its day
    const j = (await earnedView("2027-01-01", "2027-01-31"))!;
    expect(j).toMatchObject({ receivedCents: 0, heldAtStartCents: 13000, heldAtEndCents: 3000, earnedCents: 10000 });
    expect(await db.select().from(schema.bookEntries)).toEqual(before);
  });

  it("held until marked done: an event day passed without the mark is flagged", async () => {
    await saveSetting("booksDepositRecognition", "eventDone");
    const h = (await heldDeposits("2027-01-20"))!;
    const row = h.rows.find((r) => r.eventDate === "2027-01-15")!;
    expect(row.flag).toBe("Event day passed: mark it Delivered or Picked Up");
    expect(h.rows.some((r) => r.eventDate === "2026-11-10")).toBe(true);
  });
});
