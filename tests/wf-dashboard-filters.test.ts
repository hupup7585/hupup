import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-4.1-7 (Dec 3, 2026): Dashboard filters (category, placed by, channel, status, area) behind
 * dashboardFiltersOn (default Off). They narrow the sales numbers, the leaderboard and the channel split. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { channelSplit, kpis, leaderboard, listOrders } from "@/lib/admin-queries";
import { filterQuery, parseDashFilter } from "@/lib/dashboard-filters";

const DAY = "2027-05-12";
let catA = 0;
let catB = 0;
let staffId = 0;

beforeAll(async () => {
  catA = (await db.insert(schema.categories).values({ name: "Slides Df" }).returning())[0].id;
  catB = (await db.insert(schema.categories).values({ name: "Games Df" }).returning())[0].id;
  const slide = (await db.insert(schema.products).values({ categoryId: catA, name: "Slide Df", priceCents: 10000, quantity: 5 }).returning())[0].id;
  const game = (await db.insert(schema.products).values({ categoryId: catB, name: "Game Df", priceCents: 3000, quantity: 5 }).returning())[0].id;
  staffId = (await db.insert(schema.adminUsers).values({ name: "Desk Df", phone: "+18455550901", role: "secretary" }).returning())[0].id;
  const mk = async (v: Partial<typeof schema.orders.$inferInsert>, product: number, cents: number) => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: DAY, pickupDate: "2027-05-13", subtotalCents: cents, totalCents: cents, ...v } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: product, qty: 1, unitPriceCents: cents });
  };
  await mk({ channel: "POS", createdByStaffId: staffId, deliveryZone: "kj" } as never, slide, 10000);
  await mk({ channel: "PHONE", deliveryZone: "area", status: "DELIVERED" } as never, game, 3000);
  // audit: an order with both categories, saved with the map area's name, and one still waiting for payment
  const [both] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "WEB", eventDate: DAY, pickupDate: "2027-05-13", subtotalCents: 13000, totalCents: 13000, deliveryZone: "Monroe Area" } as never).returning();
  await db.insert(schema.orderItems).values([{ orderId: both.id, productId: slide, qty: 1, unitPriceCents: 10000 }, { orderId: both.id, productId: game, qty: 1, unitPriceCents: 3000 }]);
  await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "WEB", eventDate: DAY, pickupDate: "2027-05-13", subtotalCents: 5000, totalCents: 5000, deliveryZone: "Monroe Area" } as never);
});

describe("WF-4.1-7 Dashboard filters", () => {
  it("Off by default", () => expect((SETTING_DEFAULTS as Record<string, unknown>).dashboardFiltersOn).toBe(false));
  it("reads only known values from the page address", () => {
    expect(parseDashFilter({ category: "3", staff: "x", channel: "POS", status: "CANCELLED", zone: "kj" })).toEqual({ category: 3, channel: "POS", zone: "kj" });
    expect(parseDashFilter({ zone: " Monroe Area " })).toEqual({ zone: "Monroe Area" });
    expect(parseDashFilter({ zone: "<b>x</b>" })).toEqual({});
    expect(parseDashFilter({ category: "0; DROP", channel: "pos" })).toEqual({});
    expect(filterQuery({ category: 3, zone: "kj" })).toBe("&category=3&zone=kj");
    expect(filterQuery({})).toBe("");
  });
  it("no filter = the same numbers as before", async () => {
    const k = await kpis(DAY, DAY);
    expect(Number((k as unknown as { orders: number }).orders)).toBe(3);
    expect((await leaderboard(DAY, DAY)).length).toBe(2);
  });
  it("each filter narrows the numbers, the leaderboard and the split", async () => {
    const n = async (f: Parameters<typeof kpis>[2]) => Number((await kpis(DAY, DAY, f) as unknown as { orders: number }).orders);
    expect(await n({ category: catA })).toBe(2);
    // audit: the category's lines only ($100 + $100), not the whole $130 order
    expect(Number((await kpis(DAY, DAY, { category: catA }) as unknown as { revenue: number }).revenue)).toBe(20000);
    expect((await channelSplit(DAY, DAY, { category: catB })).map((x) => [x.channel, Number(x.cents)]).sort()).toEqual([["PHONE", 3000], ["WEB", 3000]]);
    expect(await n({ zone: "Monroe Area" })).toBe(1);
    expect(await n({ staff: staffId })).toBe(1);
    expect(await n({ channel: "PHONE" })).toBe(1);
    expect(await n({ status: "DELIVERED" })).toBe(1);
    expect(await n({ zone: "outside" })).toBe(0);
    expect((await leaderboard(DAY, DAY, 6, { category: catB })).map((b) => b.name)).toEqual(["Game Df"]);
    expect((await channelSplit(DAY, DAY, { zone: "kj" })).map((s) => s.channel)).toEqual(["POS"]);
  });
  it("Download CSV holds the same orders as the filtered Dashboard (audit, Dec 3, 2026)", async () => {
    const ids = async (dash?: Parameters<typeof kpis>[2]) => (await listOrders({ from: DAY, to: DAY, status: "ALL", limit: 50, dash })).length;
    expect(await ids()).toBe(3 + 1); // the Orders list's own rules: the order waiting for payment too
    expect(await ids({})).toBe(3); // the Dashboard's rules: booked orders only
    expect(await ids({ category: catA })).toBe(2);
    expect(await ids({ zone: "Monroe Area" })).toBe(1);
    expect(await ids({ zone: "area", channel: "PHONE" })).toBe(1);
    expect(await ids({ zone: "outside" })).toBe(0);
    const route = readFileSync("src/app/api/admin/orders.csv/route.ts", "utf8");
    expect(route).toContain('if (u.searchParams.get("dash") !== "1") return undefined;');
    expect(route).toContain("if (!df.dashboardFiltersOn(");
    expect(route).toContain("...(dash ? { dashboardFilters: dash } : {})");
    expect(readFileSync("src/app/admin/(app)/page.tsx", "utf8")).toContain("${dfl.isFiltered(flt) ? `&dash=1${fq}` : \"\"}");
  });
  it("the Dashboard shows the filters only while the switch is on and keeps them on the range chips", () => {
    const page = readFileSync("src/app/admin/(app)/page.tsx", "utf8");
    expect(page).toContain("const flt = filtersOn ? dfl.parseDashFilter(sp) : {};");
    expect(page).toContain("{filtersOn && (");
    expect(page).toContain("href={`/admin?range=${r}${fq}`}");
  });
});
