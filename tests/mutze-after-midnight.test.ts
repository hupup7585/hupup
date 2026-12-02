import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Mutze Shabbos after midnight (Abraham, Dec 1, 2026, 4:54 PM ET): a summer Mutze Shabbos delivery after midnight (about
   June 19 to July 3, 2027, e.g. 12:15 AM) belongs to the Saturday before: every staff screen shows it under that Saturday
   as "Mutze Shabbos, 12:15 AM", not as Sunday. The 6:00 AM cut-off is editable in Admin. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { afterMidnightMutze, clockMinutes, cutoffMinutes, mutzeTimeLabel, staffDeliveryDay, staffTimeSortKey, staffToday } from "@/lib/mutze-night";
import { mutzeDeliveryAt, staffMutze } from "@/lib/staff-mutze";
import { bookingsForDay } from "@/lib/bookings-by-date";
import { runsForDay } from "@/lib/admin-queries";
import { SETTING_DEFAULTS } from "@/lib/settings";

const SAT = "2027-06-26";
const SUN = "2027-06-27";
const ids: Record<string, number> = {};

beforeAll(async () => {
  const [cat] = await db.insert(schema.categories).values({ name: "Mn Cat", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Mn Castle", priceCents: 20000, quantity: 5, active: true }).returning();
  const [c] = await db.insert(schema.customers).values({ name: "Mn Weiss", phone: "+18455550612" }).returning();
  const order = async (key: string, v: Partial<typeof schema.orders.$inferInsert>) => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", subtotalCents: 20000, totalCents: 21625, paidCents: 21625, customerId: c.id, deliveryAddress: "5 Mn Ct, Monroe NY", eventDate: SAT, pickupDate: SUN, ...v }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 } as never);
    ids[key] = o.id;
  };
  // the Mutze Shabbos booking as New booking saves it (the Saturday, with its label)
  await order("booked", { deliveryTime: "Mutze Shabbos, delivery from 12:15 AM" });
  // the same night saved on the Sunday with the time typed in: it still belongs to the Saturday
  await order("typed", { eventDate: SUN, pickupDate: "2027-06-28", deliveryTime: "12:15 AM" });
  // the same night saved on the Sunday and picked up that Sunday: listed under Saturday, and as a pickup on Sunday
  await order("sameDayPickup", { eventDate: SUN, pickupDate: SUN, deliveryTime: "12:30 AM" });
  // a usual Saturday-night delivery on the same Saturday, before midnight: listed before the after-midnight ones
  await order("satEvening", { deliveryTime: "10:00 PM" });
  // a usual Sunday morning delivery stays on Sunday
  await order("sunday", { eventDate: SUN, pickupDate: "2027-06-28", deliveryTime: "9:00 AM" });
});

describe("the rule", () => {
  it("June 26, 2027: the Mutze Shabbos delivery time is 12:15 AM (Rabbeinu Tam + 150 minutes)", () => {
    expect(mutzeDeliveryAt(SAT, { staffMutzeDeliveryAfterMin: 150 } as never).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })).toBe("12:15 AM");
    const m = staffMutze(SAT, { ...SETTING_DEFAULTS, staffMutzeEveryWeek: true, staffMutzeDeliveryAfterMin: 150, holidaySundayPickup: "09:00" } as never);
    expect(m.ok && m.deliveryLabel).toBe("Mutze Shabbos, delivery from 12:15 AM");
  });
  it("a Sunday time from midnight until 6:00 AM belongs to the Saturday before; 6:00 AM and later stay Sunday", () => {
    expect(staffDeliveryDay(SUN, "12:15 AM")).toBe(SAT);
    expect(staffDeliveryDay(SUN, "5:59 AM")).toBe(SAT);
    expect(staffDeliveryDay(SUN, "6:00 AM")).toBe(SUN);
    expect(staffDeliveryDay(SUN, "9:00 AM")).toBe(SUN);
    expect(staffDeliveryDay(SUN, null)).toBe(SUN);
    expect(staffDeliveryDay("2027-06-28", "12:15 AM")).toBe("2027-06-28"); // a Monday: not Mutze Shabbos
    expect(staffDeliveryDay(SAT, "Mutze Shabbos, delivery from 12:15 AM")).toBe(SAT);
  });
  it("shown as 'Mutze Shabbos, 12:15 AM'", () => {
    expect(mutzeTimeLabel(SAT, "Mutze Shabbos, delivery from 12:15 AM")).toBe("Mutze Shabbos, 12:15 AM");
    expect(mutzeTimeLabel(SUN, "12:15 AM")).toBe("Mutze Shabbos, 12:15 AM");
    expect(mutzeTimeLabel(SAT, "Mutze Shabbos, delivery from 8:10 PM")).toBe("Mutze Shabbos, 8:10 PM"); // a winter one too
    expect(mutzeTimeLabel(SUN, "9:00 AM")).toBeNull();
  });
  it("the cut-off is the Admin setting (6:00 AM to start): moved to 1:00 AM, a 1:30 AM time is Sunday again", () => {
    expect(SETTING_DEFAULTS.mutzeNightCutoff).toBe("06:00");
    expect(cutoffMinutes("06:00")).toBe(360);
    expect(cutoffMinutes("bad")).toBe(360);
    expect(afterMidnightMutze(SUN, "1:30 AM", "01:00")).toBe(false);
    expect(afterMidnightMutze(SUN, "12:15 AM", "01:00")).toBe(true);
    expect(clockMinutes("delivery from 12:15 AM")).toBe(15);
  });
  it("in a day's list an after-midnight Mutze Shabbos time comes after the Saturday's other times; clock order, not text", () => {
    const k = (d: string, t: string | null) => staffTimeSortKey(d, t);
    expect(k(SAT, "10:00 PM")).toBeLessThan(k(SAT, "Mutze Shabbos, delivery from 12:15 AM"));
    expect(k(SAT, "Mutze Shabbos, delivery from 12:15 AM")).toBe(k(SUN, "12:15 AM"));
    expect(k(SUN, "12:15 AM")).toBeLessThan(k(SUN, "12:30 AM"));
    expect(k("2027-06-28", "9:00 AM")).toBeLessThan(k("2027-06-28", "10:00 AM")); // "10:00 AM" sorted before "9:00 AM" as text
    expect(k(SAT, "Mutze Shabbos, delivery from 8:10 PM")).toBe(20 * 60 + 10); // a winter one stays in the evening
    expect(k(SAT, null)).toBeGreaterThan(k(SUN, "12:30 AM")); // no time: last
  });
  it("drivers' 'today' at 12:15 AM on Sunday is still the Saturday; at 6:00 AM it is Sunday", () => {
    expect(staffToday(new Date("2027-06-27T04:15:00Z"))).toBe(SAT); // 12:15 AM Eastern (EDT)
    expect(staffToday(new Date("2027-06-27T10:00:00Z"))).toBe(SUN); // 6:00 AM
    expect(staffToday(new Date("2027-06-28T04:15:00Z"))).toBe("2027-06-28"); // Monday 12:15 AM: just Monday
  });
});

describe("the staff screens", () => {
  it("Bookings by Date: both 12:15 AM orders are on Saturday June 26, 2027, not on Sunday", async () => {
    const sat = await bookingsForDay(SAT);
    expect(sat.rentals.map((r) => r.id).sort()).toEqual([ids.booked, ids.typed, ids.sameDayPickup, ids.satEvening].sort());
    // by time: 10:00 PM first, then the after-midnight Mutze Shabbos runs (12:15 AM, 12:15 AM, 12:30 AM)
    expect(sat.rentals.map((r) => r.id)).toEqual([ids.satEvening, ids.booked, ids.typed, ids.sameDayPickup]);
    const sun = await bookingsForDay(SUN);
    expect(sun.rentals.map((r) => r.id)).toEqual([ids.sunday]);
  });
  it("Bookings by Date: a 12:30 AM delivery picked up that same Sunday is still in Sunday's Pickups (not lost)", async () => {
    const sun = await bookingsForDay(SUN);
    expect(sun.pickups.map((r) => r.id).sort()).toEqual([ids.booked, ids.sameDayPickup, ids.satEvening].sort());
    expect(sun.pickups.some((r) => r.id === ids.sunday)).toBe(false);
  });
  it("the Calendar's day list: Saturday's deliveries have both, Sunday's only the morning one", async () => {
    const sat = (await runsForDay(SAT)).filter((r) => r.kind === "delivery").map((r) => r.id).sort();
    expect(sat).toEqual([ids.booked, ids.typed, ids.sameDayPickup, ids.satEvening].sort());
    const order = (await runsForDay(SAT)).filter((r) => r.kind === "delivery").map((r) => r.id);
    expect(order[0]).toBe(ids.satEvening); // 10:00 PM first; the two 12:15 AM runs, then 12:30 AM last
    expect(order[3]).toBe(ids.sameDayPickup);
    const sun = (await runsForDay(SUN)).filter((r) => r.kind === "delivery").map((r) => r.id);
    expect(sun).toEqual([ids.sunday]);
  });
  it("the Dashboard's Today's Runs: on Saturday June 26, 2027 the after-midnight deliveries count; Sunday counts only the morning one", async () => {
    const { todaysRuns } = await import("@/lib/admin-queries");
    expect(await todaysRuns(SAT)).toEqual({ deliveries: 4, pickups: 0 });
    expect(await todaysRuns(SUN)).toEqual({ deliveries: 1, pickups: 3 });
  });
  it("every staff screen uses the one rule and shows the Mutze Shabbos time", () => {
    const cal = readFileSync("src/app/admin/(app)/calendar/page.tsx", "utf8");
    expect(cal).toContain('mutzeTimeLabel(r.event_date, r.delivery_time, cutoff) ?? "9–12"');
    const bbd = readFileSync("src/app/admin/(app)/bookings-by-date/page.tsx", "utf8");
    expect(bbd).toContain("const today = staffToday(new Date(), cutoff);"); // at 12:30 AM Sunday, "Today" is still the Saturday
    expect(bbd).toContain("mutzeTimeLabel(o.event_date, o.delivery_time, cutoff)");
    const del = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(del).toContain("staffToday(new Date(), cutoff)");
    expect(del).toContain("staffDeliveryDay(o.eventDate, o.deliveryTime, cutoff) === day");
    expect(del).toContain("mutzeTimeLabel(o.eventDate, o.deliveryTime, cutoff) ?? DELIVERY_WINDOW");
    const order = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(order).toContain("staffDeliveryDay(o.eventDate, o.deliveryTime, cutoff)");
    expect(order).toContain("data-mutze-time");
  });
  it("the Orders list: the typed 12:15 AM Sunday order shows under Saturday June 26, 2027 with its Mutze Shabbos time", async () => {
    const { listOrders } = await import("@/lib/admin-queries");
    const row = (await listOrders({ status: "ALL" })).find((o) => o.id === ids.typed)!;
    expect(row.delivery_time).toBe("12:15 AM");
    expect(staffDeliveryDay(row.event_date, row.delivery_time)).toBe(SAT);
    const page = readFileSync("src/app/admin/(app)/orders/page.tsx", "utf8");
    expect(page).toContain("staffDeliveryDay(o.event_date, o.delivery_time, mutzeCutoff)");
    expect(page).toContain("mutzeTimeLabel(o.event_date, o.delivery_time, mutzeCutoff)");
  });
  it("the Orders list date filter: June 26 to June 26, 2027 has the after-midnight orders; June 27 has only the morning one", async () => {
    const { listOrders } = await import("@/lib/admin-queries");
    const sat = (await listOrders({ status: "ALL", from: SAT, to: SAT })).map((o) => o.id).sort();
    expect(sat).toEqual([ids.booked, ids.typed, ids.sameDayPickup, ids.satEvening].sort());
    const sun = (await listOrders({ status: "ALL", from: SUN, to: SUN })).map((o) => o.id);
    expect(sun).toEqual([ids.sunday]);
    const both = await listOrders({ status: "ALL", from: SAT, to: SUN });
    expect(both).toHaveLength(5);
    expect(await listOrders({ status: "ALL", from: SAT, to: SAT, limit: 2 })).toHaveLength(2); // the limit still holds
  });
  it("the cut-off is editable in Admin > Offers (a morning time; anything else is refused)", () => {
    expect(readFileSync("src/app/admin/(app)/offers/page.tsx", "utf8")).toContain('name="mutzeNightCutoff" type="time"');
    const act = readFileSync("src/app/admin/(app)/offers/actions.ts", "utf8");
    expect(act).toContain('mutzeNightCutoff: realTime(cut) && cut <= "12:00" ? cut : "06:00"');
    expect(act).toContain("(a morning time like 06:00)");
  });
});
