import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check W-07 phase 1 (Dec 2, 2026): online booking is off by default; the Owner-only preview lists the day's
   free items and quotes with New Booking's math, and never writes an order. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { onlineBookingDay, onlineBookingMode, onlineBookingQuote } from "@/lib/online-booking";
import { quoteBooking } from "@/lib/order-pricing";
import { configDef } from "@/lib/config-registry";

const DAY = "2027-01-12"; // a plain Tuesday
const SHABBOS = "2027-01-16";
let castle = 0;

beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 2, active: true, sortOrder: 1 }).returning())[0].id;
  await db.insert(schema.products).values({ categoryId: c.id, name: "Old Slide", priceCents: 9000, quantity: 1, active: false, sortOrder: 2 });
});

describe("W-07: online booking, phase 1", () => {
  it("off by default; only off and preview can be chosen (opening it to customers waits for approved words)", async () => {
    expect(onlineBookingMode(await getSettings())).toBe("off");
    expect((configDef("siteOnlineBooking" as never) as unknown as { choices?: string[] }).choices).toEqual(["off", "preview"]);
    expect(onlineBookingMode({ siteOnlineBooking: "on" })).toBe("off");
  });
  it("lists active items with how many are free; a closed day lists none", async () => {
    const d = await onlineBookingDay(DAY);
    expect(d?.items.find((i) => i.id === castle)?.free).toBe(2);
    expect(d?.items.some((i) => i.name === "Old Slide")).toBe(false); // inactive items never show
    const sh = await onlineBookingDay(SHABBOS);
    expect(sh?.closed).toBe(true);
    expect(sh?.items).toEqual([]);
    expect(await onlineBookingDay("not-a-date")).toBeNull();
  });
  it("quotes the same as New Booking, cuts quantities to what is free, and saves nothing", async () => {
    const before = (await db.select().from(schema.orders)).length;
    const r = await onlineBookingQuote({ date: DAY, items: { [castle]: 5 }, address: "", phone: "" });
    expect(r.picked).toEqual([{ productId: castle, qty: 2 }]);
    const same = await quoteBooking({ items: [{ productId: castle, qty: 2 }], eventDate: DAY, thuSun: false, phone: null, address: null });
    expect(r.quote).toEqual(same);
    expect(r.quote?.itemsCents).toBe(40000);
    expect((await db.select().from(schema.orders)).length).toBe(before);
  });
  it("the page is for the Owner alone and has no way to save or pay", () => {
    const src = readFileSync("src/app/admin/(app)/website/online-booking/page.tsx", "utf8");
    expect(src).toContain("requireOwner(\"/admin/website/online-booking\")");
    expect(src).toContain('me.role !== "owner"');
    expect(src).not.toMatch(/createOrder|createBookingAction|insert\(|stripe|sola/i);
    expect(src.match(/<h1/g)?.length).toBe(2); // one per view (off view, preview view)
  });
});
