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
