import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * New plan CR-5 (Complete Rental p6 §4.1, plan item 34): "A 1.5-day span charges exactly 1.5 × the price, to the cent."
 * span_days is a real (floating point); its TYPE cannot change (check-migrations). Migration 0175 adds span_days_exact
 * numeric(5,2), written and read only while fractionalSpanOn is on (Off = today).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { closedDayOffer } from "@/lib/holiday-rentals";
import { bestOfferChoice, closedDayExtra, offerSwitches } from "@/lib/offers";
import { extraCents, spanColumns, spanOf } from "@/lib/span-days";
// @ts-expect-error plain JavaScript build script
import { migrationProblems } from "../scripts/check-migrations.mjs";

async function spanOrder(priceCents: number, days: number, on: boolean) {
  const [cat] = await db.insert(schema.categories).values({ name: `Bounce Houses ${Math.random()}` }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: `Castle ${Math.random()}`, priceCents, quantity: 5 }).returning();
  // a Wednesday booking kept over a closed Thursday to Friday (no holiday, no Shabbos rule)
  const [o] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: "2027-02-10", pickupDate: "2027-02-12", subtotalCents: priceCents }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: priceCents });
  await db.update(schema.orders).set(spanColumns(days, on)).where(eq(schema.orders.id, o.id));
  return o.id;
}
const setSwitch = (on: boolean) => db.execute(sql`INSERT INTO app_settings (key, value) VALUES ('fractionalSpanOn', ${JSON.stringify(on)}::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
const reg = { eventDate: "2027-02-10", holiday: false };

describe("CR-5: span days exact to the cent", () => {
  it("Off by default; a fractional span is possible today (the closed-day offer saves 1.5 days)", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).fractionalSpanOn).toBe(false);
    const offer = closedDayOffer("2027-02-11", "2027-02-01", { ...(SETTING_DEFAULTS as Record<string, unknown>) } as never, () => false);
    expect(offer?.spanDays).toBe(1.5);
    expect(offer?.spanDays && !Number.isInteger(offer.spanDays)).toBe(true);
  });

  it("span_days is floating point: 1.3 is saved as 1.2999999523; span_days_exact keeps 1.30", async () => {
    const id = await spanOrder(10000, 1.3, true);
    const r = (await db.execute(sql`SELECT span_days::float8::text AS f, span_days_exact::text AS e FROM orders WHERE id = ${id}`)).rows[0] as { f: string; e: string };
    expect(r.f).toMatch(/^1\.29999/);
    expect(r.e).toBe("1.30");
  });

  it("Off: only span_days is written and read, as today", async () => {
    expect(spanColumns(1.5, false)).toEqual({ spanDays: 1.5 });
    expect(spanOf({ spanDays: 1.5, spanDaysExact: "2.00" }, false)).toBe(1.5);
    expect(spanColumns(1.5, true)).toEqual({ spanDays: 1.5, spanDaysExact: "1.50" });
    expect(spanOf({ spanDays: 1.5, spanDaysExact: "1.50" }, true)).toBe(1.5);
    expect(spanOf({ spanDays: 1.5, spanDaysExact: null }, true)).toBe(1.5); // saved before the switch: falls back
    const id = await spanOrder(10000, 1.5, false);
    const [row] = await db.select({ e: schema.orders.spanDaysExact }).from(schema.orders).where(eq(schema.orders.id, id));
    expect(row.e).toBeNull();
  });

  it("a 1.5-day span charges exactly 1.5 × the price, to the cent (switch On, saved order priced end to end)", async () => {
    await setSwitch(true);
    try {
      for (const [price, total] of [[10000, 15000], [1999, 2999], [12345, 18518], [1, 2]] as const) {
        const id = await spanOrder(price, 1.5, true);
        const c = await bestOfferChoice(db as never, id, await offerSwitches(db as never));
        // a negative discount is the extra for the span; the rentals then cost price − discount
        expect(price - c.discountCents, `price ${price}`).toBe(total);
        expect(total).toBe(Math.round(price * 1.5)); // 1.5 × the price, rounded to the cent (half a cent up)
      }
    } finally {
      await setSwitch(false);
    }
  });

  it("Off gives today's totals for 1.5 (already exact), and On fixes the half cent floating point loses (1.15 days)", async () => {
    const castle = { id: 1, productId: 1, qty: 1, unitPriceCents: 10, category: "Bounce Houses", kind: "bounce" } as never;
    // 10 cents × 1.15 = 11.5 cents → 12. In floating point 1.15 − 1 = 0.1499999..., so today's sum gives 11
    expect(closedDayExtra([castle], 1.15, reg, {})).toBe(1);
    expect(closedDayExtra([castle], 1.15, reg, { fractionalSpanOn: true })).toBe(2);
    expect(closedDayExtra([castle], 1.5, reg, {})).toBe(closedDayExtra([castle], 1.5, reg, { fractionalSpanOn: true }));
    for (let base = 1; base <= 5000; base += 7) {
      expect(extraCents(base, 0.5, true)).toBe(extraCents(base, 0.5, false)); // 1.5: On = Off
      expect(extraCents(base, 1.15 - 1, true)).toBe(Math.round((base * 15) / 100)); // exact hundredths
    }
  });

  it("the migration only adds a column; span_days is untouched", () => {
    const m = readFileSync("drizzle/0175_span_days_exact.sql", "utf8");
    expect(m).toContain('ADD COLUMN IF NOT EXISTS "span_days_exact" numeric(5, 2)');
    expect(migrationProblems("0175_span_days_exact.sql", m)).toEqual([]);
    // the TYPE change itself would be refused
    expect(migrationProblems("0999_x.sql", 'ALTER TABLE "orders" ALTER COLUMN "span_days" TYPE numeric(5,2);').length).toBe(1);
  });
});
