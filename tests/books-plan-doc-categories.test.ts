import { describe, expect, it, vi } from "vitest";

/* Website-First p8 and Complete Rental System p14 (Books plan B7, N12; Dec 3, 2026). Open question D2: the labor name. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { addDocCategories, docCategoriesChoice } from "@/lib/books-doc-categories";

const names = async () => (await db.select().from(schema.bookCategories)).filter((c) => c.active).map((c) => c.name);

describe("Books plan B7: document expense categories", () => {
  it("nothing added to start", async () => {
    expect(await docCategoriesChoice()).toBe("");
    expect(await addDocCategories(null)).toEqual([]);
    expect(await names()).not.toContain("Cleaning");
  });
  it("Website-First choice adds Cleaning, Rent and Labor, once", async () => {
    await saveSetting("booksDocCategories", "website");
    await addDocCategories(null);
    await addDocCategories(null);
    const n = await names();
    for (const x of ["Cleaning", "Rent", "Labor"]) expect(n.filter((y) => y === x)).toHaveLength(1);
    expect(n).not.toContain("Payroll");
  });
  it("Complete Rental System choice adds Payroll and Contractors; existing names are untouched", async () => {
    await saveSetting("booksDocCategories", "complete");
    await addDocCategories(null);
    const n = await names();
    for (const x of ["Cleaning", "Rent", "Payroll", "Contractors", "Wages", "Fuel and vehicle"]) expect(n).toContain(x);
  });
});
