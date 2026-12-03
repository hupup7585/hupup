import { afterEach, describe, expect, it, vi } from "vitest";

/* New plan, difference 3 (availability, informational only) as a switch (Abraham, Dec 3, 2026, 1:39 PM). Off =
   never shown (today); on: "likely free / likely booked", never a number; words draft (preview only). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { renderToStaticMarkup } from "react-dom/server";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { availDate, availabilityFor, availabilityInfo, checkAvailWords } from "@/lib/availability-info";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});

describe("availability as a guide", () => {
  it("Off by default; live site only with every word the Owner's", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.siteAvailabilityInfoOn, d.siteAvailabilityWords]).toEqual([false, ""]);
    expect(availabilityInfo({}, { VERCEL_ENV: "preview" })).toBeNull();
    expect(availabilityInfo({ siteAvailabilityInfoOn: true }, { VERCEL_ENV: "production" })).toBeNull();
    expect(availabilityInfo({ siteAvailabilityInfoOn: true }, { VERCEL_ENV: "preview" })?.label).toBe("Check a date");
    expect(checkAvailWords("label: Pick a day")).toBeNull();
    expect(checkAvailWords("count: 3")).toMatch(/Names/);
  });
  it("dates from today up to a year ahead only", () => {
    const now = new Date("2026-12-03T17:00:00Z");
    expect(availDate("2026-12-03", now)).toBe("2026-12-03");
    expect(availDate("2026-12-02", now)).toBeNull();
    expect(availDate("2028-01-01", now)).toBeNull();
    expect(availDate("not a date", now)).toBeNull();
  });
  it("free while a unit is free, booked when none is or the item is unknown; the page never shows a number", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle Bouncer", priceCents: 20000, quantity: 3, active: true, sortOrder: 1 }).returning();
    const [z] = await db.insert(schema.products).values({ categoryId: c.id, name: "Zero Bouncer", priceCents: 20000, quantity: 0, active: true, sortOrder: 2 }).returning();
    const day = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    expect(await availabilityFor(p.id, day)).toBe("free");
    expect(await availabilityFor(z.id, day)).toBe("booked");
    expect(await availabilityFor(999999, day)).toBe("booked");
    process.env.VERCEL_ENV = "preview";
    await saveSetting("siteItemPagesOn" as never, true as never);
    const mod = await import("@/app/rentals/[item]/page");
    const off = renderToStaticMarkup(await mod.default({ params: Promise.resolve({ item: "castle-bouncer" }), searchParams: Promise.resolve({ date: day }) }));
    expect(off).not.toContain("data-availability-info");
    await saveSetting("siteAvailabilityInfoOn" as never, true as never);
    const on = renderToStaticMarkup(await mod.default({ params: Promise.resolve({ item: "castle-bouncer" }), searchParams: Promise.resolve({ date: day }) }));
    expect(on).toContain('data-availability-answer="free"');
    expect(on).toContain("only a guide, not a booking");
    expect(on).not.toMatch(/\b3 (left|free|available|in stock)\b/);
    const bad = renderToStaticMarkup(await mod.default({ params: Promise.resolve({ item: "castle-bouncer" }), searchParams: Promise.resolve({ date: "2020-01-01" }) }));
    expect(bad).toContain("Please pick a date");
  });
});
