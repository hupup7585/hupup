import { describe, expect, it, vi } from "vitest";

/* Q10 (built behind a Books Options choice; today stays): who enters equipment values. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
const me = { userId: null as number | null, role: "secretary", name: "Office", phone: "" };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => me, requireOwner: async () => me, requireStaff: async () => me }));
vi.mock("@/lib/books", async (orig) => ({ ...(await orig<typeof import("@/lib/books")>()), requireBooks: async () => me, canWriteBooks: async () => true }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { parseUnitValueLines } from "@/lib/books-unit-values";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const said = async (p: Promise<unknown>) => {
  try {
    await p;
    return "";
  } catch (e) {
    return String((e as Error).message);
  }
};
const unit = async (code: string) => (await db.select().from(schema.equipmentUnits)).find((u) => u.code === code)!;

describe("Q10: who enters equipment values", () => {
  it("parses lines; a bad line or a unit listed twice saves nothing", () => {
    expect(parseUnitValueLines("BH-01: 2,500.00, 1800\nBH-02: 99").lines).toEqual([
      { code: "BH-01", replacementCents: 250000, costCents: 180000 },
      { code: "BH-02", replacementCents: 9900, costCents: null },
    ]);
    expect(parseUnitValueLines("BH-01 2500").error).toMatch(/write it like/);
    expect(parseUnitValueLines("BH-01: 1\nbh-01: 2").error).toMatch(/twice/);
  });

  it("empty (today): refused here; Owner: the Secretary is refused, the Owner saves (logged); office: the Secretary saves", async () => {
    const A = await import("@/app/admin/(app)/bookkeeping/actions");
    const [c] = await db.insert(schema.categories).values({ name: "Bounce", sortOrder: 1, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 2, active: true }).returning();
    await db.insert(schema.equipmentUnits).values([{ productId: p.id, code: "BH-01", purchasePriceCents: 100000 }, { productId: p.id, code: "BH-02" }]);
    expect(await said(A.saveUnitValuesAction(form({ values: "BH-01: 2500" })))).toMatch(/entered in Equipment Units/);
    await saveSetting("booksUnitValuesWho", "owner");
    expect(await said(A.saveUnitValuesAction(form({ values: "BH-01: 2500" })))).toMatch(/Only the Owner/);
    me.role = "owner";
    expect(await said(A.saveUnitValuesAction(form({ values: "BH-01: 2500\nNOPE-9: 1" })))).toMatch(/No unit with the code NOPE-9. Nothing was saved/);
    expect((await unit("BH-01")).replacementValueCents).toBeNull();
    expect(await said(A.saveUnitValuesAction(form({ values: "BH-01: 2500" })))).toMatch(/1 unit saved/);
    expect(await unit("BH-01")).toMatchObject({ replacementValueCents: 250000, purchasePriceCents: 100000 });
    const log = (await db.select().from(schema.auditLog)).find((a) => a.action === "books.unit_value_set")!;
    expect(log.after).toMatchObject({ before: { replacementValueCents: null }, after: { replacementValueCents: 250000 } });
    me.role = "secretary";
    await saveSetting("booksUnitValuesWho", "office");
    expect(await said(A.saveUnitValuesAction(form({ values: "BH-02: 300, 200" })))).toMatch(/1 unit saved/);
    expect(await unit("BH-02")).toMatchObject({ replacementValueCents: 30000, purchasePriceCents: 20000 });
  });
});
