import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/* Website-First p8 and p4 (Books plan B8, N13; Dec 3, 2026): equipment value and repairs; never on the public website. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { unitValues, unitValuesOn } from "@/lib/books-unit-values";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

describe("Books plan B8: equipment value and repairs", () => {
  it("not shown to start", async () => {
    expect(await unitValuesOn()).toBe(false);
  });
  it("lists cost, replacement value and repairs per unit, with totals", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Bounce", sortOrder: 1, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 2, active: true }).returning();
    const [a] = await db.insert(schema.equipmentUnits).values({ productId: p.id, code: "CASTLE-01", purchasePriceCents: 150000, replacementValueCents: 200000, purchaseDate: "2025-04-01" }).returning();
    await db.insert(schema.equipmentUnits).values({ productId: p.id, code: "CASTLE-02" });
    await db.insert(schema.unitStatusHistory).values({ unitId: a.id, fromStatus: "available", toStatus: "damaged", reason: "Seam tear", at: new Date("2026-06-10T15:00:00Z") });
    await db.insert(schema.unitStatusHistory).values({ unitId: a.id, fromStatus: "damaged", toStatus: "available", at: new Date("2026-06-12T15:00:00Z") });
    const v = await unitValues();
    expect(v).toMatchObject({ costCents: 150000, replacementCents: 200000, missingValues: 1 });
    expect(v.rows[0]).toMatchObject({ item: "Castle", code: "CASTLE-01", repairs: [{ day: "2026-06-10", status: "damaged", reason: "Seam tear" }] });
  });
  it("the cost and replacement value never reach public pages or the public API", () => {
    const pub = files("src/app").filter((f) => !f.includes("/admin") && !f.includes("(app)"));
    for (const f of pub) expect(readFileSync(f, "utf8"), f).not.toMatch(/replacementValueCents|purchasePriceCents|books-unit-values/);
  });
});
