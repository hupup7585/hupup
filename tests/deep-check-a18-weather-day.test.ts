import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check A-18 (Abraham, Dec 2, 2026, 8:40 PM ET): weather day tools and store credit, both off by default. Move,
   credit and refund paths; no customer message without approved words; nothing charged or refunded by itself. */
const sent = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<Record<string, unknown>>()), sendOrderText: async (i: { body: string }) => (sent.push(i.body), { texted: true, emailed: false, message: "Texted" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { addDays, todayISO } from "@/lib/dates";
import { creditOf, giveCredit, moveForWeather, useCredit, weatherDayOrders, weatherMessage, weatherOn, creditOn, weatherWords } from "@/lib/weather-day";

const day = addDays(todayISO(), 5);
let pid = 0, cust = 0, oid = 0, unpaid = 0;
const who = { userId: null, name: "Owner" };
beforeAll(async () => {
  const c = (await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning())[0].id;
  pid = (await db.insert(schema.products).values({ categoryId: c, name: "Castle Bouncer", priceCents: 12000, quantity: 1, active: true }).returning())[0].id;
  cust = (await db.insert(schema.customers).values({ name: "Rain Family", phone: "+18455552000" }).returning())[0].id;
  const mk = async (paid: number) => {
    const id = (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: cust, eventDate: day, pickupDate: addDays(day, 1), subtotalCents: 12000, totalCents: 12000, paidCents: paid }).returning())[0].id;
    await db.insert(schema.orderItems).values({ orderId: id, productId: pid, qty: 1, unitPriceCents: 12000 });
    return id;
  };
  oid = await mk(12000);
  unpaid = await mk(0);
});

describe("A-18: weather day tools", () => {
  it("default off: tools, credit and words", () => {
    const D = SETTING_DEFAULTS as Record<string, unknown>;
    expect([weatherOn(D), creditOn(D), weatherWords(D)]).toEqual([false, false, null]);
    expect(weatherWords({ weatherWordsDraft: "Rain today", weatherWordsApproved: false })).toBeNull();
  });
  it("lists the day's live bookings", async () => {
    const rows = await weatherDayOrders(day);
    expect(rows.map((r) => r.order.id).sort()).toEqual([oid, unpaid].sort());
    expect(rows[0].customer?.name).toBe("Rain Family");
    // audit: a booking On Hold is listed too
    await db.update(schema.orders).set({ status: "ON_HOLD" }).where(eq(schema.orders.id, unpaid));
    expect((await weatherDayOrders(day)).map((r) => r.order.id)).toContain(unpaid);
    await db.update(schema.orders).set({ status: "CONFIRMED" }).where(eq(schema.orders.id, unpaid));
  });
  it("move: same items and length on the new day; logged; a past day is refused", async () => {
    expect((await moveForWeather(oid, addDays(todayISO(), -1), who)).ok).toBe(false);
    // CR-11: a day of a booking over several days (one payment) keeps its date, as in Edit Order
    await db.update(schema.orders).set({ paymentGroupId: oid }).where(eq(schema.orders.id, oid));
    expect((await moveForWeather(oid, addDays(day, 7), who)).message).toBe("Not moved. This day is booked together with other days (one payment), so its date can't be moved here. The order was not changed.");
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, oid)))[0].eventDate).toBe(day);
    await db.update(schema.orders).set({ paymentGroupId: null }).where(eq(schema.orders.id, oid));
    const to = addDays(day, 7);
    const r = await moveForWeather(oid, to, who);
    expect(r.ok, r.message).toBe(true);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, oid));
    expect([o.eventDate, o.pickupDate, o.paidCents]).toEqual([to, addDays(to, 1), 12000]);
    expect((await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, oid))).some((h) => /Moved for weather/.test(h.reason ?? ""))).toBe(true);
  });
  it("credit: up to what was paid, tracked per customer, marked used; the order's money is not changed", async () => {
    expect((await giveCredit(unpaid, "50", who)).ok).toBe(false); // nothing paid
    expect((await giveCredit(oid, "130", who)).message).toMatch(/up to \$120\.00/);
    expect((await giveCredit(oid, "100", who)).ok).toBe(true);
    expect((await giveCredit(oid, "30", who)).ok).toBe(false); // only $20 left for this order
    expect((await creditOf(cust)).balanceCents).toBe(10000);
    expect((await useCredit(cust, "150", null, who)).ok).toBe(false);
    expect((await useCredit(cust, "40", unpaid, who)).ok).toBe(true);
    expect((await creditOf(cust)).balanceCents).toBe(6000);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, oid));
    expect([o.paidCents, o.refundedCents ?? 0]).toEqual([12000, 0]);
  });
  it("refund only on the order page (a link), never by itself; the message needs approved words", async () => {
    const page = readFileSync("src/app/admin/(app)/calendar/weather/page.tsx", "utf8");
    expect(page).toContain("Refund on the Order Page");
    expect(readFileSync("src/lib/weather-day.ts", "utf8")).not.toMatch(/refundPayment|issueRefund|sola/i);
    expect((await weatherMessage(oid, { weatherWordsDraft: "Rain words", weatherWordsApproved: false }, null)).ok).toBe(false);
    expect(sent).toEqual([]);
    expect((await weatherMessage(oid, { weatherWordsDraft: "Rain words", weatherWordsApproved: true }, null)).ok).toBe(true);
    expect(sent).toEqual(["Rain words"]);
  });
  it("the actions check the switches and the Owner for credit", () => {
    const a = readFileSync("src/app/admin/(app)/calendar/weather/actions.ts", "utf8");
    expect(a).toContain('if (staff.role !== "owner") return back(day, "Only the Owner can give store credit.");');
    expect(a).toContain("Weather day tools are off in All Settings.");
  });
});
