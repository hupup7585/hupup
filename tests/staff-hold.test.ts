import { beforeAll, describe, expect, it, vi } from "vitest";

/* Staff hold (Abraham, Nov 26, 2026, 11:19 PM ET: "mark a order on hold for a custom time ... as long its on hold it
   will not go out and not go back to stock. Just on hold. Till it's booked. Or the hold is finished."). Admin only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }), requireOwner: async () => ({ userId: null, role: "owner" }), requireStaff: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true, emailed: false, message: "" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { checkBookable } from "@/lib/availability";
import { HoldError, expireStaffHolds, holdEndFrom, holdUntilLabel, putOnHold } from "@/lib/staff-hold";
import { createBookingAction } from "@/app/admin/(app)/pos/actions";
import { putOnHoldAction, releaseHoldAction, sendPayLinkAction, updateStatusAction } from "@/app/admin/(app)/orders/actions";
import { markPaid, releaseExpired } from "@/lib/orders";
import { runsForDay, staffHoldsForDay } from "@/lib/admin-queries";
import { afterAll as pinAfterAll, beforeAll as pinBeforeAll } from "vitest";
// Deep check Nov 30 W (time bomb): the bookings below are dated in Dec 2026, so the clock is pinned (the real clock made
// them past days, or their holds and staff holds ended, from early to late December)
pinBeforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-29T17:00:00Z"));
});
pinAfterAll(() => vi.useRealTimers());

let castle = 0;
const DATE = "2026-12-16"; // a Wednesday
const base = { name: "Sara Klein", email: "", deliveryTime: "", notes: "", termsVia: "phone", amountPaid: "", address: "12 Forest Road, Monroe" };
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const free = (date = DATE) => checkBookable(castle, 1, date);

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET ??= "test-secret-for-signed-links-0123456789";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 18999, quantity: 1, active: true }).returning())[0].id;
});

describe("the end of the hold", () => {
  it("shown as 'On hold until Sunday, November 29th, 6:00 PM' (Eastern)", () => {
    expect(holdUntilLabel(new Date("2026-11-29T23:00:00Z"))).toBe("On hold until Sunday, November 29th, 6:00 PM");
    expect(holdUntilLabel(new Date("2026-12-01T14:05:00Z"))).toBe("On hold until Tuesday, December 1st, 9:05 AM");
    expect(holdUntilLabel(new Date("2026-12-22T17:00:00Z"))).toBe("On hold until Tuesday, December 22nd, 12:00 PM");
    expect(holdUntilLabel(new Date("2026-12-13T17:00:00Z"))).toBe("On hold until Sunday, December 13th, 12:00 PM");
  });
  it("a length in minutes, hours or days, or an exact Eastern date and time; never in the past or over 90 days", async () => {
    const now = new Date("2026-11-27T15:00:00Z");
    expect((await holdEndFrom({ amount: "30", unit: "minutes" }, now)).toISOString()).toBe("2026-11-27T15:30:00.000Z");
    expect((await holdEndFrom({ amount: "2", unit: "hours" }, now)).toISOString()).toBe("2026-11-27T17:00:00.000Z");
    expect((await holdEndFrom({ amount: "3", unit: "days" }, now)).toISOString()).toBe("2026-11-30T15:00:00.000Z");
    expect((await holdEndFrom({ date: "2026-11-29", time: "18:00" }, now)).toISOString()).toBe("2026-11-29T23:00:00.000Z");
    expect((await holdEndFrom({ date: "2027-03-15", time: "18:00" }, new Date("2027-03-01T12:00:00Z"))).toISOString()).toBe("2027-03-15T22:00:00.000Z"); // summer time
    await expect(holdEndFrom({ date: "2026-11-26", time: "10:00" }, now)).rejects.toThrow(HoldError);
    await expect(holdEndFrom({ amount: "91", unit: "days" }, now)).rejects.toThrow(/at most 90 days/);
    await expect(holdEndFrom({ amount: "abc", unit: "hours" }, now)).rejects.toThrow(HoldError);
    await expect(holdEndFrom({ amount: "2", unit: "weeks" }, now)).rejects.toThrow(HoldError);
    await expect(holdEndFrom({ date: "2026-11-29", time: "" }, now)).rejects.toThrow(HoldError);
  });
});

describe("New booking: Put on hold", () => {
  let id = 0;
  it("reserves the items for everyone until the end; status On hold; not a delivery", async () => {
    expect(await free()).toBe(1);
    const r = await createBookingAction({ ...base, date: DATE, items: { [castle]: 1 }, phone: "845-555-0180", payment: "hold", holdAmount: "2", holdUnit: "days" });
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(/On hold until/);
    id = r.orderId!;
    const o = await order(id);
    expect(o.status).toBe("ON_HOLD");
    expect(o.holdExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 47 * 3_600_000);
    expect(await free()).toBe(0); // website, phone and staff all read this
    const other = await createBookingAction({ ...base, date: DATE, items: { [castle]: 1 }, phone: "845-555-0181", payment: "later" });
    expect(other.ok).toBe(false);
    expect((await runsForDay(DATE)).some((x) => x.id === id)).toBe(false); // not on the delivery list
    expect((await staffHoldsForDay(DATE)).map((x) => x.id)).toEqual([id]); // on the calendar as On hold
    expect((await db.select().from(schema.unitBookings).where(eq(schema.unitBookings.orderId, id)))).toHaveLength(0);
  });
  it("a bad hold length books nothing", async () => {
    const r = await createBookingAction({ ...base, date: "2026-12-17", items: { [castle]: 1 }, phone: "845-555-0182", payment: "hold", holdAmount: "0", holdUnit: "hours" });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Not booked/);
    expect(await free("2026-12-17")).toBe(1);
  });
  it("extend, shorten, then release early: items free again, kept as Hold expired, audited", async () => {
    expect((await putOnHoldAction(id, form({ amount: "5", unit: "days" }))).message).toMatch(/Changed\. On hold until/);
    expect((await putOnHoldAction(id, form({ amount: "1", unit: "hours" }))).ok).toBe(true);
    const o = await order(id);
    expect(o.holdExpiresAt!.getTime()).toBeLessThan(Date.now() + 2 * 3_600_000);
    expect((await releaseHoldAction(id)).ok).toBe(true);
    expect((await order(id)).status).toBe("HOLD_EXPIRED");
    expect(await free()).toBe(1);
    const audit = (await db.select().from(schema.auditLog)).filter((a) => a.entityId === String(id)).map((a) => a.action);
    expect(audit).toEqual(expect.arrayContaining(["order.staff_hold", "order.staff_hold_changed", "order.staff_hold_released"]));
    expect((await releaseHoldAction(id)).ok).toBe(false); // already released
  });
  it("put on hold again after it expired: the whole order is checked again (refused when the item was taken)", async () => {
    const taken = await createBookingAction({ ...base, date: DATE, items: { [castle]: 1 }, phone: "845-555-0183", payment: "later" });
    expect(taken.ok).toBe(true);
    const r = await putOnHoldAction(id, form({ amount: "2", unit: "hours" }));
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/no longer free/);
    expect((await order(id)).status).toBe("HOLD_EXPIRED");
    await updateStatusAction(taken.orderId!, "CANCELLED", "test");
    expect((await putOnHoldAction(id, form({ date: "2026-12-10", time: "18:00" }))).ok).toBe(true);
    expect((await order(id)).status).toBe("ON_HOLD");
  });
});

describe("how a hold ends", () => {
  const mk = async (date: string, hours = 3) => {
    const r = await createBookingAction({ ...base, date, items: { [castle]: 1 }, phone: "845-555-0190", payment: "hold", holdAmount: String(hours), holdUnit: "hours" });
    expect(r.ok).toBe(true);
    return r.orderId!;
  };
  it("booked: Confirmed is a normal booking (no end time)", async () => {
    const id = await mk("2026-12-22");
    expect((await updateStatusAction(id, "CONFIRMED")).ok).toBe(true);
    const o = await order(id);
    expect([o.status, o.holdExpiresAt]).toEqual(["CONFIRMED", null]);
    expect(await free("2026-12-22")).toBe(0);
  });
  it("paid in full: confirmed", async () => {
    const id = await mk("2026-12-23");
    const o = await order(id);
    await markPaid(id, o.totalCents ?? o.subtotalCents, "cash");
    expect((await order(id)).status).toBe("CONFIRMED");
  });
  it("time is up: items free at once; the job shows Hold expired (never deleted, never Cancelled)", async () => {
    const id = await mk("2026-12-24");
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, id));
    expect(await free("2026-12-24")).toBe(1); // back in stock right at the end time
    await releaseExpired(); // the cart/link release never touches it
    expect((await order(id)).status).toBe("ON_HOLD");
    expect(await expireStaffHolds()).toBeGreaterThan(0);
    expect((await order(id)).status).toBe("HOLD_EXPIRED");
    expect((await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id)))).toHaveLength(1);
  });
  it("a payment after it expired: confirmed if still free, Needs attention if taken", async () => {
    const id = await mk("2027-01-19");
    await db.update(schema.orders).set({ status: "HOLD_EXPIRED", holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, id));
    const o = await order(id);
    await markPaid(id, o.totalCents ?? o.subtotalCents, "cash");
    expect((await order(id)).status).toBe("CONFIRMED");
    const id2 = await mk("2027-01-20");
    await db.update(schema.orders).set({ status: "HOLD_EXPIRED", holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, id2));
    const other = await createBookingAction({ ...base, date: "2027-01-20", items: { [castle]: 1 }, phone: "845-555-0191", payment: "later" });
    expect(other.ok).toBe(true);
    const o2 = await order(id2);
    await markPaid(id2, o2.totalCents ?? o2.subtotalCents, "cash");
    expect((await order(id2)).status).toBe("NEEDS_ATTENTION");
  });
  it("a payment link sent during the hold keeps the hold's time; unpaid at the end it is Hold expired, not Cancelled", async () => {
    const id = await mk("2026-12-28", 48);
    const end = (await order(id)).holdExpiresAt!;
    expect((await sendPayLinkAction(id)).ok).toBe(true);
    const o = await order(id);
    expect(o.status).toBe("PENDING_PAYMENT");
    expect(o.linkHoldKind).toBe("staff_hold");
    expect(o.holdExpiresAt!.getTime()).toBe(end.getTime()); // the later of the hold's end and the 25-minute link
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, id));
    await releaseExpired();
    expect((await order(id)).status).toBe("PENDING_PAYMENT");
    await expireStaffHolds();
    expect((await order(id)).status).toBe("HOLD_EXPIRED");
    expect((await sendPayLinkAction(id)).ok).toBe(false); // ended: put it on hold again first
  });
});

describe("deep check Nov 29 S47: the payment link sent again from a staff hold", () => {
  it("keeps the hold's own end and stays a staff-hold link (never cut to 25 minutes; ends as Hold expired)", async () => {
    const r = await createBookingAction({ ...base, date: "2026-12-29", items: { [castle]: 1 }, phone: "845-555-0189", payment: "hold", holdAmount: "72", holdUnit: "hours" });
    expect(r.ok).toBe(true);
    const id = r.orderId!;
    const end = (await order(id)).holdExpiresAt!;
    expect((await sendPayLinkAction(id)).ok).toBe(true);
    expect((await sendPayLinkAction(id)).ok).toBe(true); // "the text never came": sent again
    const o = await order(id);
    expect(o.linkHoldKind).toBe("staff_hold");
    expect(o.holdExpiresAt!.getTime()).toBe(end.getTime());
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, id));
    await releaseExpired();
    await expireStaffHolds();
    expect((await order(id)).status).toBe("HOLD_EXPIRED");
  });
});

describe("deep check Nov 29 S49: a staff hold changed to Payment pending from the status menu", () => {
  it("stays a staff hold: at its end it is Hold expired, not Cancelled", async () => {
    const r = await createBookingAction({ ...base, date: "2026-12-30", items: { [castle]: 1 }, phone: "845-555-0188", payment: "hold", holdAmount: "5", holdUnit: "hours" });
    expect(r.ok).toBe(true);
    const id = r.orderId!;
    expect((await updateStatusAction(id, "PENDING_PAYMENT", "test")).ok).toBe(true);
    expect((await order(id)).linkHoldKind).toBe("staff_hold");
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, id));
    await releaseExpired();
    await expireStaffHolds();
    expect((await order(id)).status).toBe("HOLD_EXPIRED");
  });
});

describe("deep check Nov 29 S50: New York times around the clock changes", () => {
  it("an Eastern date and time is the right moment on both clock-change days (Sola report times and staff holds)", async () => {
    const { easternToDate } = await import("@/lib/sola-phonepay");
    const ny = (s: string) => easternToDate(s).toLocaleString("en-US", { timeZone: "America/New_York", hour12: false });
    for (const [s, want] of [
      ["2027-03-14 01:30", "3/14/2027, 01:30:00"],
      ["2027-03-14 03:30", "3/14/2027, 03:30:00"],
      ["2027-03-14 06:00", "3/14/2027, 06:00:00"],
      ["2027-11-07 03:00", "11/7/2027, 03:00:00"],
      ["2027-11-07 05:30", "11/7/2027, 05:30:00"],
      ["2027-07-01 18:00", "7/1/2027, 18:00:00"],
      ["2027-01-15 09:15", "1/15/2027, 09:15:00"],
    ]) expect(ny(s), s).toBe(want);
  });
});

describe("refusals and stock locks", () => {
  it("a booked or paid order can't be put on hold; the status buttons can't set On hold", async () => {
    const b = await createBookingAction({ ...base, date: "2027-01-05", items: { [castle]: 1 }, phone: "845-555-0192", payment: "later" });
    expect((await putOnHold(b.orderId!, new Date(Date.now() + 3_600_000), null)).ok).toBe(false);
    expect((await updateStatusAction(b.orderId!, "ON_HOLD")).ok).toBe(false);
    expect((await updateStatusAction(b.orderId!, "HOLD_EXPIRED")).ok).toBe(false);
  });
  it("two holds at the same moment for the last unit: only one gets it", async () => {
    const mk = async (phone: string) => (await createBookingAction({ ...base, date: "2027-01-12", items: { [castle]: 1 }, phone, payment: "later" })).orderId!;
    const a = await mk("845-555-0193");
    await updateStatusAction(a, "CANCELLED", "test");
    const b = await mk("845-555-0194");
    await updateStatusAction(b, "CANCELLED", "test");
    const end = new Date(Date.now() + 3_600_000);
    const r = await Promise.all([putOnHold(a, end, null), putOnHold(b, end, null)]);
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    expect(await free("2027-01-12")).toBe(0);
  });
});
