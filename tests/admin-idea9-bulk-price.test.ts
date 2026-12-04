import { beforeAll, describe, expect, it, vi } from "vitest";

/* Admin idea #9 (Dec 4, 2026): change many prices at once on a later day. bulkPriceChangeOn Off (and it needs the
   existing scheduled prices, priceHistoryOn). Each item gets its own scheduled price; nothing changes today. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";
import { addDays, todayISO } from "@/lib/dates";
import { bulkPreview, bulkPriceOn, bulkProblem, newPrice, scheduleBulk } from "@/lib/bulk-price";
import { applyDuePrices, upcomingPrices } from "@/lib/product-prices";

const D = SETTING_DEFAULTS as Record<string, unknown>;
let cat = 0, other = 0, castle = 0, slide = 0, boat = 0;
const st = async () => (await getSettings()) as unknown as Record<string, unknown>;
const later = addDays(todayISO(), 10);

beforeAll(async () => {
  cat = (await db.insert(schema.categories).values({ name: "Bounce Houses", ivrDigit: 1, sortOrder: 1, active: true }).returning())[0].id;
  other = (await db.insert(schema.categories).values({ name: "Boats", ivrDigit: 2, sortOrder: 2, active: true }).returning())[0].id;
  castle = (await db.insert(schema.products).values({ categoryId: cat, name: "Castle", priceCents: 15000, quantity: 1, active: true }).returning())[0].id;
  slide = (await db.insert(schema.products).values({ categoryId: cat, name: "Slide", priceCents: 22050, quantity: 1, active: true }).returning())[0].id;
  boat = (await db.insert(schema.products).values({ categoryId: other, name: "Paddle Boat", priceCents: 9000, quantity: 1, active: true }).returning())[0].id;
});

describe("Admin idea #9: bulk price change", () => {
  it("Off by default (and needs scheduled prices on); in All Settings and explained", () => {
    expect(D.bulkPriceChangeOn).toBe(false);
    expect(D.bulkPriceRound).toBe("none");
    expect(bulkPriceOn(D)).toBe(false);
    expect(bulkPriceOn({ bulkPriceChangeOn: true })).toBe(false);
    expect(bulkPriceOn({ bulkPriceChangeOn: true, priceHistoryOn: true })).toBe(true);
    for (const k of ["bulkPriceChangeOn", "bulkPriceRound"]) {
      expect(configDef(k)?.mode, k).toBe("edit");
      expect(CONFIG_EXPLANATIONS[k as keyof typeof CONFIG_EXPLANATIONS], k).toBeTruthy();
    }
  });
  it("new prices: percent or dollars, up or down, each rounding, never below zero", () => {
    expect(newPrice(15000, "percent", 10, "none")).toBe(16500);
    expect(newPrice(22050, "percent", 10, "none")).toBe(24255);
    expect(newPrice(22050, "percent", 10, "dollar")).toBe(24300);
    expect(newPrice(22050, "percent", 10, "five")).toBe(24500);
    expect(newPrice(9000, "amount", -25, "none")).toBe(6500);
    expect(newPrice(9000, "amount", -200, "none")).toBe(0);
  });
  it("checks the input: a later day, a reason, a sensible amount", () => {
    const ok = { categoryId: 0, mode: "percent" as const, value: 5, round: "none" as const, effectiveFrom: later, reason: "Season" };
    expect(bulkProblem(ok)).toBeNull();
    expect(bulkProblem({ ...ok, effectiveFrom: todayISO() })).toMatch(/after today/);
    expect(bulkProblem({ ...ok, reason: " " })).toMatch(/reason/);
    expect(bulkProblem({ ...ok, value: 0 })).toMatch(/how much/);
    expect(bulkProblem({ ...ok, value: 500 })).toMatch(/between/);
  });
  it("Off: nothing is scheduled", async () => {
    const r = await scheduleBulk(await st(), { categoryId: cat, mode: "percent", value: 10, round: "none", effectiveFrom: later, reason: "Season" }, 1);
    expect(r.ok).toBe(false);
    expect(await upcomingPrices()).toHaveLength(0);
  });
  it("On: one category only, each item scheduled for the day; today's prices unchanged until that day", async () => {
    await saveSetting("priceHistoryOn" as never, true as never);
    await saveSetting("bulkPriceChangeOn" as never, true as never);
    expect((await bulkPreview({ categoryId: cat, mode: "percent", value: 10, round: "dollar" })).map((r) => [r.name, r.toCents])).toEqual([["Castle", 16500], ["Slide", 24300]]);
    const r = await scheduleBulk(await st(), { categoryId: cat, mode: "percent", value: 10, round: "dollar", effectiveFrom: later, reason: "Season" }, 1);
    expect(r).toEqual({ ok: true, count: 2 });
    // a second press schedules nothing twice
    expect(await scheduleBulk(await st(), { categoryId: cat, mode: "percent", value: 10, round: "dollar", effectiveFrom: later, reason: "Season" }, 1)).toEqual({ ok: false, message: "These prices were already scheduled for that day." });
    const up = await upcomingPrices();
    expect(up.map((u) => u.productId).sort()).toEqual([castle, slide].sort());
    expect((await db.select().from(schema.products).where(eq(schema.products.id, castle)))[0].priceCents).toBe(15000);
    expect((await db.select().from(schema.products).where(eq(schema.products.id, boat)))[0].priceCents).toBe(9000);
    await applyDuePrices(later);
    expect((await db.select().from(schema.products).where(eq(schema.products.id, castle)))[0].priceCents).toBe(16500);
    expect((await db.select().from(schema.products).where(eq(schema.products.id, boat)))[0].priceCents).toBe(9000);
  });
  it("the Catalog page shows the form only while on; the action is Owner only", () => {
    const page = readFileSync("src/app/admin/(app)/catalog/page.tsx", "utf8");
    expect(page).toContain("{bulkOn && (");
    const act = readFileSync("src/app/admin/(app)/catalog/actions.ts", "utf8");
    expect(act.slice(act.indexOf("export async function scheduleBulkPriceAction"))).toContain('requireOwner("/admin/catalog")');
  });
});
