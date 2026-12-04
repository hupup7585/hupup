import { beforeEach, afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Q19 (Abraham, Tue Dec 1, 2026, 11:05 PM ET), with his addition:
 * 1. No new phone card payment starts in the last 10 minutes before the Shabbos / Yom Tov cut-off (Admin, default 10). A
 *    caller who reaches payment then keeps the order held and gets the payment link (it pauses over Shabbos and reopens
 *    after it for the two hours, Q18 / Q21).
 * 2. A phone card try that still finishes after the cut-off: a decline adds no extra minutes, and a payment is flagged
 *    for the Owner's review, the same as payment-link payments.
 * 3. The spoken line for the 10 minutes is a slot editable in Admin, not played until Abraham approves its words.
 * New York times, Friday Jan 15, 2027: candle lighting 4:37 PM, cut-off 4:22 PM, so no new card payment from 4:12 PM.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { cardPayStopsSoon } from "@/lib/payments-closed";
import { holdAfterDecline } from "@/lib/late-payment";
import { flagPhonePaidAfterCutoff, PAID_AFTER_CUTOFF_REASON } from "@/lib/paid-after-cutoff";
import { PROMPTS, promptWaiting } from "@/lib/ivr/prompts";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes); // the times this file was written with (closing line, Dec 1, 2026)

const at = (iso: string) => {
  vi.setSystemTime(new Date(iso));
  process.env.HUP_CALENDAR_NOW = iso;
  return new Date(iso);
};
beforeAll(() => vi.useFakeTimers({ toFake: ["Date"] }));
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});
async function order(holdEnds: Date, paidCents = 0) {
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-01-18", pickupDate: "2027-01-19", subtotalCents: 15000, totalCents: 15000, paidCents, holdExpiresAt: holdEnds, linkHoldKind: "phone" } as never).returning();
  return o;
}
const row = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

describe("Q19: no new phone card payment in the last 10 minutes before the cut-off", () => {
  it("Friday: 4:11 PM card payments still start; from 4:12 PM (10 minutes before 4:22 PM) none; after the cut-off the closed rules apply", async () => {
    expect(await cardPayStopsSoon(at("2027-01-15T21:11:00Z"))).toBe(false); // 11 minutes before
    expect(await cardPayStopsSoon(at("2027-01-15T21:12:30Z"))).toBe(true);
    expect(await cardPayStopsSoon(at("2027-01-15T21:21:00Z"))).toBe(true);
    expect(await cardPayStopsSoon(at("2027-01-15T21:23:00Z"))).toBe(false); // the cut-off itself: everything is closed (shabbesStop)
    expect(await cardPayStopsSoon(at("2027-01-12T21:15:00Z"))).toBe(false); // a Tuesday
  });

  it("the minutes are editable in Admin (20 starts at 4:02 PM; 0 turns it off)", async () => {
    await saveSetting("phoneCardStopMinutes" as never, "20" as never, null, "test");
    expect(await cardPayStopsSoon(at("2027-01-15T21:03:00Z"))).toBe(true);
    await saveSetting("phoneCardStopMinutes" as never, "0" as never, null, "test");
    expect(await cardPayStopsSoon(at("2027-01-15T21:15:00Z"))).toBe(false);
    await saveSetting("phoneCardStopMinutes" as never, "10" as never, null, "test");
  });

  it("the phone sends the payment link instead (order kept held): checked before the card route and before every new card try", () => {
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).toMatch(/async function cardPayRoute\([^)]*\)[^{]*\{\n  \/\/ Q19[^\n]*\n  if \(await \(await import\("@\/lib\/payments-closed"\)\)\.cardPayStopsSoon\(\)\) return null;/);
    const go = flow.slice(flow.indexOf('async "phonepay-go"(ctx, vr) {'));
    const stop = go.indexOf("cardPayStopsSoon()");
    expect(stop).toBeGreaterThan(-1);
    expect(stop).toBeLessThan(go.indexOf("startAttempt(o, ctx.callSid"));
    expect(go.slice(stop, stop + 400)).toContain('return back(vr, "paylink", { o });');
  });

  it("the spoken line is a slot editable in Admin, waiting for Abraham's words: not played", () => {
    expect((PROMPTS as Record<string, { pending?: boolean }>).card_cutoff_soon?.pending).toBe(true);
    expect(promptWaiting({}, "card_cutoff_soon" as never)).toBe(true);
    expect(promptWaiting({ card_cutoff_soon: { approvedAt: "2026-12-02" } } as never, "card_cutoff_soon" as never)).toBe(false);
    expect(readFileSync("src/lib/ivr/flow.ts", "utf8")).toContain('if (promptWaiting(ctx.prompts, "card_cutoff_soon")) return;');
  });
});

describe("Q19 backup: a phone card try that still finishes after the cut-off", () => {
  // Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET): the default is now 10 minutes; this file checks the mechanism with 5
  beforeEach(async () => {
    await (await import("@/lib/settings")).saveSetting("payDeclineMinutes" as never, "5" as never, null, "test");
  });
  it("a decline after the cut-off adds no extra minutes (before it, the usual 5)", async () => {
    at("2027-01-15T21:30:00Z"); // 4:30 PM, after the cut-off
    const late = await order(new Date("2027-01-15T21:40:00Z"));
    await holdAfterDecline([late.id], "q19-late", new Date());
    expect((await row(late.id)).holdExpiresAt!.toISOString()).toBe("2027-01-15T21:40:00.000Z");
    at("2027-01-15T20:00:00Z"); // 3:00 PM, before
    const early = await order(new Date("2027-01-15T20:10:00Z"));
    await db.update(schema.orders).set({ linkOpenedAt: new Date() }).where(eq(schema.orders.id, early.id));
    await holdAfterDecline([early.id], "q19-early", new Date());
    expect((await row(early.id)).holdExpiresAt!.toISOString()).toBe("2027-01-15T20:15:00.000Z");
  });

  it("a payment that finishes after the cut-off is flagged for the Owner's review, the same as a payment-link payment", async () => {
    at("2027-01-15T21:30:00Z");
    const late = await order(new Date("2027-01-15T21:40:00Z"), 15000);
    expect(await flagPhonePaidAfterCutoff([late.id], 15000, "ref-q19", new Date())).toBe(true);
    expect((await row(late.id)).status).toBe("NEEDS_ATTENTION");
    const { latestAttentionReason } = await import("@/lib/status-history");
    expect(await latestAttentionReason(late.id)).toBe(PAID_AFTER_CUTOFF_REASON);
    at("2027-01-15T20:00:00Z");
    const early = await order(new Date("2027-01-15T20:10:00Z"), 15000);
    expect(await flagPhonePaidAfterCutoff([early.id], 15000, "ref-q19b", new Date())).toBe(false);
    expect((await row(early.id)).status).toBe("PENDING_PAYMENT");
  });

  it("every phone card payment path runs the check before the 'payment received' messages (Sola PhonePay twice, Stripe)", () => {
    const sp = readFileSync("src/lib/sola-phonepay.ts", "utf8");
    // Payments deep check Dec 2 item 11: the old matchPhonePay (no callers) was taken out, so one Sola PhonePay path is left
    // Sola word listener (Dec 3, 2026): recordHeardApproval is the second path, with the same check before the notices
    expect(sp.match(/flagPhonePaidAfterCutoff\(waited,/g)).toHaveLength(2);
    expect(sp.indexOf("flagPhonePaidAfterCutoff(waited, cents, ref, at)")).toBeLessThan(sp.indexOf("paymentReceivedNotices(orderId, cents)"));
    for (const [a, b] of [["flagPhonePaidAfterCutoff(waited, c.paid.amountCents", "paymentReceivedNotices(orderId, c.paid.amountCents)"]]) expect(sp.indexOf(a)).toBeGreaterThan(-1), expect(sp.indexOf(a)).toBeLessThan(sp.indexOf(b, sp.indexOf(a) - 2000));
    const st = readFileSync("src/lib/stripe-pay-voice.ts", "utf8");
    expect(st.indexOf("flagPhonePaidAfterCutoff(waitedIds")).toBeLessThan(st.indexOf("if (fresh) await paymentReceivedNotices"));
  });
});
