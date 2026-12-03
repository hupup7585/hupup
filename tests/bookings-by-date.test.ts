import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Bookings by Date (Abraham, Dec 1, 2026, 4:36 PM ET: "I must have an extra entry with all orders divided by date ...
   Search any date, and see all orders. Also from the past. Now I cannot go back."). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { bookingsForDay, dayOrToday, daySums, nextDay, prevDay } from "@/lib/bookings-by-date";
import { listOrders } from "@/lib/admin-queries";

const PAST = "2026-11-03"; // a passed Tuesday
let ids: Record<string, number> = {};
beforeAll(async () => {
  const [cat] = await db.insert(schema.categories).values({ name: "Bd Cat", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Bd Castle", priceCents: 20000, quantity: 5, active: true }).returning();
  const [c] = await db.insert(schema.customers).values({ name: "Bd Klein", phone: "+18455550411" }).returning();
  const order = async (key: string, v: Partial<typeof schema.orders.$inferInsert>) => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: PAST, pickupDate: "2026-11-04", subtotalCents: 20000, totalCents: 21625, paidCents: 21625, customerId: c.id, deliveryAddress: "1 Bd Lane, Monroe NY", deliveryTime: "8 to 11 AM", ...v }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 } as never);
    ids[key] = o.id;
  };
  await order("delivered", { status: "PICKED_UP" });
  await order("unpaid", { status: "PENDING_PAYMENT", paidCents: 0, totalCents: 10813, subtotalCents: 10000 });
  await order("cancelled", { status: "CANCELLED", paidCents: 0 });
  await order("abandoned", { status: "CANCELLED", customerId: null, paidCents: 0 }); // an abandoned phone cart
  await order("earlier", { eventDate: "2026-11-01", pickupDate: PAST }); // rented Sunday, picked up on the day
  await order("otherDay", { eventDate: "2026-11-10", pickupDate: "2026-11-11" });
});

describe("Bookings by Date: every order for one date, past days too", () => {
  it("a past date shows every order rented that day, any status, but no abandoned phone cart", async () => {
    const { rentals } = await bookingsForDay(PAST);
    expect(rentals.map((r) => r.id).sort()).toEqual([ids.delivered, ids.unpaid, ids.cancelled].sort());
    const r = rentals.find((x) => x.id === ids.delivered)!;
    expect(r).toMatchObject({ customer_name: "Bd Klein", customer_phone: "+18455550411", delivery_time: "8 to 11 AM", delivery_address: "1 Bd Lane, Monroe NY", items: "1 × Bd Castle", paid_cents: 21625 });
  });
  it("orders picked up that day (rented earlier) are in the second list", async () => {
    const { pickups } = await bookingsForDay(PAST);
    expect(pickups.map((r) => r.id)).toEqual([ids.earlier]);
  });
  it("the day's count and money: cancelled orders are listed but not counted", async () => {
    const s = daySums((await bookingsForDay(PAST)).rentals);
    expect(s).toEqual({ count: 2, totalCents: 21625 + 10813, paidCents: 21625, cancelled: 1 });
  });
  it("any date, no limit: years back and ahead work; a bad date falls back to today", async () => {
    expect((await bookingsForDay("2019-01-01")).rentals).toEqual([]);
    expect((await bookingsForDay("2031-06-15")).rentals).toEqual([]);
    expect((await bookingsForDay("2026-02-30")).rentals).toEqual([]);
    expect(dayOrToday("2020-05-05", "2026-12-01")).toBe("2020-05-05");
    expect(dayOrToday("not-a-date", "2026-12-01")).toBe("2026-12-01");
    expect(dayOrToday(undefined, "2026-12-01")).toBe("2026-12-01");
  });
  it("Previous Day and Next Day cross months and years", () => {
    expect(prevDay("2026-12-01")).toBe("2026-11-30");
    expect(nextDay("2026-12-31")).toBe("2027-01-01");
    expect(prevDay("2024-03-01")).toBe("2024-02-29");
  });
  it("the Orders page from/to filter finds a past day's orders", async () => {
    const list = await listOrders({ status: "ALL", from: PAST, to: PAST, showCancelled: true }); // Q70: cancelled only with Show Cancelled
    expect(list.map((o) => o.id).sort()).toEqual([ids.delivered, ids.unpaid, ids.cancelled].sort());
  });
});

describe("the page, the menu entry and the Calendar", () => {
  const page = readFileSync("src/app/admin/(app)/bookings-by-date/page.tsx", "utf8");
  it("a date picker plus Previous Day, Today and Next Day; each order links to the order; Owner and Secretary", () => {
    for (const s of ['type="date" name="date"', "data-prev-day", "data-today-link", "data-next-day", "href={orderPath(o.id)}", "await requireAdmin()"]) expect(page).toContain(s);
    for (const h of ["Order Number", "Customer", "Phone", "Items", "Delivery Time", "Address", "Total", "Paid", "Status"]) expect(page).toContain(`"${h}"`);
    expect(page).toContain("data-day-count");
    expect(page).toContain("data-day-total");
  });
  it("it saves nothing (no actions, no writes)", () => {
    expect(page).not.toMatch(/use server|Action|\.insert\(|\.update\(|\.delete\(/);
    expect(readFileSync("src/lib/bookings-by-date.ts", "utf8")).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b|\.insert\(|\.update\(/);
  });
  it("the side menu has Bookings by Date (Owner and Secretary), right after Orders", () => {
    const side = readFileSync("src/components/Sidebar.tsx", "utf8");
    expect(side).toMatch(/\["\/admin\/orders", ClipboardList, "Orders", OS\],\n\s+\["\/admin\/bookings-by-date", CalendarSearch, "Bookings by Date", OS\]/);
  });
  it("the Calendar: a past day opens Bookings by Date; New Booking is not offered for a past day; the week arrows have no lower limit", () => {
    const cal = readFileSync("src/app/admin/(app)/calendar/page.tsx", "utf8");
    expect(cal).toContain("d < today ? `/admin/bookings-by-date?date=${d}` : q({ day: d })");
    expect(cal).toContain("{selected >= today && <Link className=\"btn\" href={`/admin/pos?date=${selected}`}>+ New Booking</Link>}");
    expect(cal).toContain("data-day-bookings-link");
  });
  it("the Calendar's week and month arrows go back as far as asked", async () => {
    const { shiftWeeks, shiftMonthWeeks, weekStart } = await import("@/lib/week-rows");
    expect(shiftWeeks(weekStart("2026-12-01"), -1)).toBe("2026-11-22");
    expect(shiftMonthWeeks(weekStart("2026-12-01"), -1)).toBe("2026-11-01"); // the week with Nov 1 (a Sunday)
    let s = weekStart("2026-12-01");
    for (let i = 0; i < 60; i++) s = shiftWeeks(s, -1);
    expect(s < "2025-11-01").toBe(true);
  });
});

describe("decided item A15: a date range, print and Download CSV (Off by default)", () => {
  it("Off by default; the page offers a To date, Print and Download CSV only while it is on", async () => {
    const { SETTING_DEFAULTS } = await import("@/lib/settings");
    const { rangeOn } = await import("@/lib/bookings-by-date");
    expect(rangeOn(SETTING_DEFAULTS as unknown as Record<string, unknown>)).toBe(false);
    const page = readFileSync("src/app/admin/(app)/bookings-by-date/page.tsx", "utf8");
    expect(page).toContain("const range = ranged && sp.to && sp.to !== day ? rangeDays(day, sp.to) : null;");
    expect(page).toMatch(/\{ranged && \(\s*<label className="block">\s*<span className="label">To \(Optional\)<\/span>/);
  });
  it("a range is every day in turn, at most 31 days; a backwards or bad range is not a range", async () => {
    const { rangeDays } = await import("@/lib/bookings-by-date");
    expect(rangeDays("2026-11-01", "2026-11-03")).toEqual(["2026-11-01", "2026-11-02", "2026-11-03"]);
    expect(rangeDays("2026-01-01", "2026-12-31")).toHaveLength(31);
    expect(rangeDays("2026-11-03", "2026-11-01")).toBeNull();
    expect(rangeDays("2026-11-03", "nope")).toBeNull();
  });
  it("the CSV lists each day's rentals and pickups with the date (no abandoned phone carts)", async () => {
    const { bookingsForRange, rangeDays, rangeSheet } = await import("@/lib/bookings-by-date");
    const sheet = rangeSheet(await bookingsForRange(rangeDays("2026-11-01", PAST)!), (id) => `#${id}`);
    expect(sheet.header).toEqual(["Date", "Kind", "Order Number", "Customer", "Phone", "Items", "Delivery Time", "Address", "Total", "Paid", "Status"]);
    const kinds = sheet.rows.map((r) => `${r[0]} ${r[1]} ${r[2]}`);
    expect(kinds).toContain(`2026-11-01 Rental #${ids.earlier}`);
    expect(kinds).toContain(`${PAST} Pickup #${ids.earlier}`);
    expect(kinds).toContain(`${PAST} Rental #${ids.delivered}`);
    expect(kinds.some((k) => k.endsWith(`#${ids.abandoned}`))).toBe(false);
    expect(sheet.rows.find((r) => r[2] === `#${ids.delivered}`)!.slice(8)).toEqual(["216.25", "216.25", "PICKED_UP"]);
  });
  it("the download checks the page's own permission and the switch, and is logged", () => {
    const route = readFileSync("src/app/api/admin/bookings-by-date/export/route.ts", "utf8");
    expect(route).toContain('canAny(s, ["/admin/bookings-by-date"])');
    expect(route).toContain("if (!rangeOn(");
    expect(route).toContain('logExport(s.userId, "bookings-by-date")');
  });
});
