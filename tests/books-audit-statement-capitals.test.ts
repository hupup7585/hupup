import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { STATEMENT_PHONE_CARD_APPROVED, statementMethod } from "@/lib/invoices";

/* Books audit Dec 2, 2026: the customer statement shows each payment's method with its capital (capitals style
   guide: only the capitals change); the phone card code waits for Abraham's word (draft). */
describe("statement payment methods", () => {
  it("only the capitals change", () => {
    expect(["cash", "check", "zelle", "card", "sola", "stripe", "bank", "other"].map((m) => statementMethod(m))).toEqual(["Cash", "Check", "Zelle", "Card", "Sola", "Stripe", "Bank", "Other"]);
  });
  it("the phone card code is unchanged until Abraham approves its word", () => {
    expect(STATEMENT_PHONE_CARD_APPROVED).toBe(false);
    expect(statementMethod("sola_phonepay")).toBe("sola_phonepay");
    expect(statementMethod("sola_phonepay", true)).toBe("Card by phone");
  });
});

describe("Books audit Dec 4: Abraham approves the phone card word in Admin (Document Words Approved: phonecard)", () => {
  it("the customer statement shows the chosen word only once approved", async () => {
    const { db, schema } = await import("@/lib/db");
    const { saveSetting } = await import("@/lib/settings");
    const { createDoc, issueDoc, statement } = await import("@/lib/invoices");
    const inv = await createDoc({ kind: "invoice", customerName: "Phone Card Family", issueDate: "2026-12-01", termsDays: 0, lines: [{ description: "Rental", qty: 1, unitCents: 5000 }] } as never, null);
    await issueDoc(inv.id, null);
    await db.insert(schema.bookEntries).values({ entryDate: "2026-12-02", kind: "income", category: "Rentals", amountCents: 5000, taxCents: 0, method: "sola_phonepay", invoiceId: inv.id, source: "manual" } as never);
    await saveSetting("booksPhoneCardWord" as never, "cardByPhone" as never);
    const what = async () => (await statement("Phone Card Family")).map((r) => r.what).join(" | ");
    expect(await what()).toContain("sola_phonepay");
    await saveSetting("booksDocWordsApproved" as never, "phonecard" as never);
    expect(await what()).not.toContain("sola_phonepay");
  });
});

