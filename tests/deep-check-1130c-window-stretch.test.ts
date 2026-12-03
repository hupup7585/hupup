import { describe, expect, it, vi, beforeAll } from "vitest";

/*
 * Abraham's Shabbes window (Nov 29, 2026): a link refused for Shabbes "will open again right after Shabbes ... and stay
 * open for one hour, until {end}". Board item 13 fixed the old +4 minutes stretching that hour. The new payment-link
 * timer (0bec9836) must not stretch it either: starting to pay, the add-3 button and a decline inside the hour.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { holdRefusedLinkForShabbes, paymentsClosed } from "@/lib/payments-closed";
import { SHABBES_EXTRA_MINUTES, bookingLock, erevCandleLighting } from "@/lib/jewish-calendar";
import { addMinutesToHold, holdAfterDecline, holdForCardPage, keepHoldWhileActive, linkExpired } from "@/lib/late-payment";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes); // the times this file was written with (closing line, Dec 1, 2026)

const min = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
function week(friday: string) {
  const candles = erevCandleLighting(friday)!;
  const opens = bookingLock(min(candles, 1)).opensAt!;
  return { candles, end: min(opens, -SHABBES_EXTRA_MINUTES) };
}
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
async function refusedLink() {
  const { candles, end } = week("2027-01-15");
  const refusedAt = min(candles, -5);
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-03-01", pickupDate: "2027-03-02", subtotalCents: 15000, totalCents: 15000, holdExpiresAt: min(refusedAt, 8) } as never).returning();
  const c = (await paymentsClosed(refusedAt))!;
  await holdRefusedLinkForShabbes([o.id], c.until!, refusedAt);
  return { id: o.id, until: c.until!, end };
}

describe("Deep check Nov 30 (06:15 merge, items 13 + 25): the one hour after Shabbes is never stretched by the payment-link timer", () => {
  it("'Agree and pay' 1 minute before {end}: the hold still ends at {end}", async () => {
    const { id, until } = await refusedLink();
    await keepHoldWhileActive([id], min(until, -2));
    await holdForCardPage([id], min(until, -1));
    expect((await order(id)).holdExpiresAt!.getTime()).toBe(until.getTime());
    expect(await linkExpired([{ order: await order(id) }], min(until, 3))).toBe(true);
  });
  it("the add-3 button 40 seconds before {end} adds nothing past {end}", async () => {
    const { id, until } = await refusedLink();
    const r = await addMinutesToHold([id], new Date(until.getTime() - 40_000));
    expect((await order(id)).holdExpiresAt!.getTime()).toBe(until.getTime());
    expect(r.ok).toBe(false);
  });
  it("a decline 2 minutes before {end} adds nothing past {end}", async () => {
    const { id, until } = await refusedLink();
    await holdAfterDecline([id], "dec-w1", min(until, -2));
    expect((await order(id)).holdExpiresAt!.getTime()).toBe(until.getTime());
  });
});

describe("PA-25: extra minutes past {end} (Admin choice, default: {end} wins)", () => {
  const setRule = async (v: string) => (await import("@/lib/settings")).saveSetting("payWindowEndRule" as never, v as never);
  it("default end: start paying at {end} - 2 minutes stays at {end}", async () => {
    expect(((await import("@/lib/settings")).SETTING_DEFAULTS as Record<string, unknown>).payWindowEndRule).toBe("end");
    const { id, until } = await refusedLink();
    await holdForCardPage([id], min(until, -2));
    expect((await order(id)).holdExpiresAt!.getTime()).toBe(until.getTime());
  });
  it("startOnce: start paying at {end} - 2 minutes gets the full 5 minutes past {end}, once; add and decline stay capped", async () => {
    await setRule("startOnce");
    const { id, until } = await refusedLink();
    await holdForCardPage([id], min(until, -2));
    expect((await order(id)).holdExpiresAt!.getTime()).toBe(min(until, 3).getTime());
    const b = await refusedLink();
    await holdAfterDecline([b.id], "pa25-dec", min(b.until, -2));
    expect((await order(b.id)).holdExpiresAt!.getTime()).toBe(b.until.getTime());
    await setRule("end");
  });
  it("addPast: the add button at {end} - 40 seconds runs past {end}; start paying and a decline stay capped", async () => {
    await setRule("addPast");
    const { id, until } = await refusedLink();
    const r = await addMinutesToHold([id], new Date(until.getTime() - 40_000));
    expect(r.ok).toBe(true);
    expect((await order(id)).holdExpiresAt!.getTime()).toBe(min(until, 3).getTime());
    const b = await refusedLink();
    await holdForCardPage([b.id], min(b.until, -2));
    expect((await order(b.id)).holdExpiresAt!.getTime()).toBe(b.until.getTime());
    await setRule("end");
  });
});
