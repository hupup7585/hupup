import { describe, expect, it, vi } from "vitest";

/* Books audit Dec 2, 2026: matching a statement line by hand never checked the entry numbers. A typo matched the line
   to an entry that does not exist, and one entry could be matched to two lines. Equipment took 2.5 units and failed
   with "Something went wrong". */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/books", async (orig) => ({ ...(await orig<typeof import("@/lib/books")>()), requireBooks: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { url: u }); } }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addEntry } from "@/lib/books";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const call = async (fn: (f: FormData) => Promise<unknown>, o: Record<string, string>) => decodeURIComponent((await fn(form(o)).catch((e: { url?: string }) => e.url)) as string);
const line = async (desc: string) => (await db.insert(schema.bookBankLines).values({ account: "bank", lineDate: "2027-02-03", description: desc, amountCents: -2500 } as never).returning())[0];
const status = async (id: number) => (await db.select().from(schema.bookBankLines).where(eq(schema.bookBankLines.id, id)))[0];

describe("matching a statement line by hand", () => {
  it("a number that is not an entry is refused and the line stays unmatched", async () => {
    const { matchLineAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const l = await line("Typo");
    const url = await call(matchLineAction, { id: String(l.id), entryIds: "999999" });
    expect(url).toContain("There is no entry number 999999 in the books.");
    expect((await status(l.id)).status).toBe("unmatched");
  });
  it("a real entry is matched; the same entry on a second line is refused", async () => {
    const { matchLineAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const e = await addEntry({ entryDate: "2027-02-03", kind: "expense", category: "Fuel", amountCents: 2500, method: "card" } as never, null);
    const a = await line("First");
    const b = await line("Second");
    expect(await call(matchLineAction, { id: String(a.id), entryIds: `#${e.id}` })).toContain("Line matched.");
    expect((await status(a.id)).matchedEntryIds).toEqual([e.id]);
    expect(await call(matchLineAction, { id: String(b.id), entryIds: String(e.id) })).toContain(`Entry number ${e.id} is already matched to another statement line.`);
    expect((await status(b.id)).status).toBe("unmatched");
  });
  it("ignoring a line needs no entry number (as before)", async () => {
    const { matchLineAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const l = await line("Transfer");
    expect(await call(matchLineAction, { id: String(l.id), ignore: "1" })).toContain("Line marked as ignored.");
  });
});

describe("equipment", () => {
  it("quantity and years are whole numbers", async () => {
    const { addEquipmentAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    for (const [qty, lifeYears] of [["2.5", "5"], ["2", "4.5"]]) {
      expect(await call(addEquipmentAction, { name: "Bounce house", purchaseDate: "2027-01-05", cost: "1000", qty, lifeYears })).toContain("Check the quantity and years.");
    }
    expect(await call(addEquipmentAction, { name: "Bounce house", purchaseDate: "2027-01-05", cost: "1000", qty: "2", lifeYears: "5" })).toContain("Bounce house added to equipment.");
  });
});

describe("bills", () => {
  it("a due date before the bill date is refused; the same day or later is saved", async () => {
    const { addBillAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    expect(await call(addBillAction, { vendor: "Fuel Co", billDate: "2027-03-10", dueDate: "2027-03-01", amount: "50" })).toContain("The due date can't be before the bill date.");
    expect(await call(addBillAction, { vendor: "Fuel Co", billDate: "2027-03-10", dueDate: "2027-03-10", amount: "50" })).toMatch(/Bill number \d+ saved\./);
  });
});

describe("categories", () => {
  it("renaming to a name another category has is refused with a plain message; too long is refused", async () => {
    const { toggleCategoryAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const [a] = await db.insert(schema.bookCategories).values({ name: "Audit Fuel", kind: "expense" }).returning();
    await db.insert(schema.bookCategories).values({ name: "Audit Tolls", kind: "expense" });
    expect(await call(toggleCategoryAction, { id: String(a.id), rename: "Audit Tolls", active: "on" })).toContain('There is already a category called "Audit Tolls".');
    expect(await call(toggleCategoryAction, { id: String(a.id), rename: "x".repeat(61), active: "on" })).toContain("60 characters at most");
    expect(await call(toggleCategoryAction, { id: String(a.id), rename: "Audit Gas", active: "on" })).toContain("Category updated.");
    expect(await call(toggleCategoryAction, { id: String(a.id), active: "" })).toContain("Category updated.");
    const [row] = await db.select().from(schema.bookCategories).where(eq(schema.bookCategories.id, a.id));
    expect(row).toMatchObject({ name: "Audit Gas", active: false });
  });
});
