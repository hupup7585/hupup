import { describe, expect, it, vi } from "vitest";

/* Books audit (Dec 3, 2026): no Books Options text can hold a full card number. Eleven text options (invoice footer,
   business address, legal name and others) had checks that let one through. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: null, role: "owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));

import { getSettings } from "@/lib/settings";

describe("Books Options: never a card number", () => {
  it("refuses a card number in any text option; nothing is saved", async () => {
    const { saveBooksOptionsAction } = await import("@/app/admin/(app)/bookkeeping/books-options-actions");
    for (const key of ["booksInvoiceFooter", "booksBusinessAddress", "booksLegalName", "booksBackupPlan"]) {
      const r = await saveBooksOptionsAction({ [key]: "Pay with 4111 1111 1111 1111" }, []);
      expect(r.ok, key).toBe(false);
      expect(r.message).toMatch(/card number/);
      expect(String(((await getSettings()) as unknown as Record<string, unknown>)[key] ?? "")).toBe("");
    }
  });
  it("ordinary text and short numbers still save", async () => {
    const { saveBooksOptionsAction } = await import("@/app/admin/(app)/bookkeeping/books-options-actions");
    expect((await saveBooksOptionsAction({ booksInvoiceFooter: "Thank you. Call (845) 777-7585, card ending 1111." }, [])).ok).toBe(true);
  });
});

describe("Books free text: never a card number (milestones, cash count, supplies)", () => {
  it("each refuses one", async () => {
    const card = "Paid with 4111 1111 1111 1111";
    const { saveSetting } = await import("@/lib/settings");
    const { addSupply, moveSupply } = await import("@/lib/books-supplies");
    await expect(addSupply(card, "each", 0, null)).rejects.toThrow(/card number/);
    const s = await addSupply("Stakes", "each", 0, null);
    await expect(moveSupply({ supplyId: s.id, kind: "damaged", qty: 1, reason: card }, { role: "owner", userId: null })).rejects.toThrow(/card number/);
    const { recordCashCount } = await import("@/lib/books-cash-count");
    await expect(recordCashCount("2026-12-02", 1000, null, card)).rejects.toThrow(/card number/);
    const { db, schema } = await import("@/lib/db");
    const [inv] = await db.insert(schema.bookInvoices).values({ kind: "invoice", status: "open", issueDate: "2026-12-01", dueDate: "2026-12-31", amountCents: 10000, customerName: "Test" } as never).returning();
    await saveSetting("booksMilestones", "on");
    const { saveMilestones } = await import("@/lib/books-milestones");
    await expect(saveMilestones(inv.id, `2026-12-10, 50.00, ${card}\nrest, 2026-12-20`, null)).rejects.toThrow(/card number/);
  });
});

describe("every Books form field: never a card number", () => {
  it("a card number in any field of a Books action is refused (mileage notes, a category name)", async () => {
    const A = await import("@/app/admin/(app)/bookkeeping/actions");
    const f = new FormData();
    f.set("name", "Card 4111 1111 1111 1111");
    let msg = "";
    try {
      await A.addCategoryAction(f);
    } catch (e) {
      msg = String((e as Error).message);
    }
    expect(msg).toMatch(/card number/);
    const { db, schema } = await import("@/lib/db");
    expect((await db.select().from(schema.bookCategories)).some((c) => /4111/.test(c.name))).toBe(false);
  });
  it("the three Books action files read every field through the checked reader", async () => {
    const { readFileSync } = await import("node:fs");
    for (const n of ["actions", "gl-actions", "invoice-actions"]) {
      const src = readFileSync(`src/app/admin/(app)/bookkeeping/${n}.ts`, "utf8");
      expect(src, n).toMatch(/const s = \(f: FormData, k: string\) => \{\n\s+const v = String\(f\.get\(k\) \?\? ""\)\.trim\(\);\n\s+assertNoCardNumber\(v\);/);
    }
  });
});
