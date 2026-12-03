import { describe, expect, it, vi } from "vitest";

/* Books Spec P4-1, P4-19 (Dec 3, 2026): equipment details; in-service date and salvage only with the accountant's OK. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { depreciation } from "@/lib/books-reports";
import { setEquipmentDetails } from "@/lib/books-equipment";

describe("Books Spec P4-1, P4-19: equipment details", () => {
  it("depreciation as today until the option is on and ticked; then in-service date and salvage count", async () => {
    const [q] = await db.insert(schema.bookEquipment).values({ name: "Bounce house", purchaseDate: "2026-01-15", costCents: 600000, qty: 1, lifeYears: 5 }).returning();
    await setEquipmentDetails(q.id, { assetTag: "BH-1", condition: "Good", location: "Garage", inServiceDate: "2026-07-01", salvageCents: 100000 }, null);
    const today = (await depreciation(2026)).find((x) => x.id === q.id)!;
    expect(today.thisYearCents).toBe(120000); // 12 months of 600000 / 5
    await saveSetting("booksEquipmentDetails", "on");
    expect((await depreciation(2026)).find((x) => x.id === q.id)!.thisYearCents).toBe(120000); // not ticked yet
    await saveSetting("booksOptionsAccountantOk", "booksEquipmentDetails");
    const d = (await depreciation(2026)).find((x) => x.id === q.id)!;
    expect(d.thisYearCents).toBe(50000); // 6 months of (600000 - 100000) / 5
    const later = (await depreciation(2035)).find((x) => x.id === q.id)!;
    expect(later.accumulatedCents).toBe(500000);
    expect(later.bookValueCents).toBe(100000);
  });

  it("checks: condition list, dates, salvage, locked purchase month", async () => {
    const [q] = await db.insert(schema.bookEquipment).values({ name: "Trailer", purchaseDate: "2026-02-10", costCents: 300000, qty: 1, lifeYears: 5 }).returning();
    await expect(setEquipmentDetails(q.id, { condition: "Shiny" }, null)).rejects.toThrow("condition");
    await expect(setEquipmentDetails(q.id, { inServiceDate: "2026-01-01" }, null)).rejects.toThrow("before the purchase");
    await expect(setEquipmentDetails(q.id, { salvageCents: 400000 }, null)).rejects.toThrow("at most the cost");
    await db.insert(schema.bookLocks).values({ month: "2026-02", status: "locked" });
    await expect(setEquipmentDetails(q.id, { salvageCents: 1000 }, null)).rejects.toThrow("locked");
    const r = await setEquipmentDetails(q.id, { serial: "TR-99", location: "Yard" }, null);
    expect(r).toMatchObject({ serial: "TR-99", location: "Yard", salvageCents: null });
  });
});

/* O26 audit sweep follow-up (Dec 3, 2026): equipmentDetailsAction change the books through a helper that writes the Activity log
   (bookAudit, with who and what; before and after where something is changed). The sweep reads only the action's own
   text, so this proves the record is written. */
describe("every change above is in the Activity log", () => {
  it("has the audit rows", async () => {
    const acts = (await db.select().from(schema.auditLog)).map((a) => a.action);
    for (const a of ["books.equipment_details_set"]) expect(acts).toContain(a);
  });
});
