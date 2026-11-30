import { describe, expect, it, vi } from "vitest";

/* Settings plan, step 2 (customer words): the invoice email's subject and text (Abraham's approved words, Nov 15, 2026)
   are on Settings > Wording; the email sent uses the Owner's words; {number} and {link} are guarded. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { checkWords, clearWordsCache, loadWords, WORD_KEY } from "@/lib/customer-words";
import { INVOICE_EMAIL_DRAFT } from "@/lib/invoice-share";
import { saveSetting } from "@/lib/settings";

describe("the invoice email words", () => {
  it("start as Abraham's approved words", () => {
    expect(INVOICE_EMAIL_DRAFT.subject("INV-1001")).toBe("Hup Up Attractions Invoice #1001");
    expect(INVOICE_EMAIL_DRAFT.body("INV-1001", "https://x")).toBe(
      "Thank you for choosing Hup Up Attractions! Here is your invoice, Invoice #1001. You can view it and print it here:\nhttps://x\n\nIf you have any questions, please call us at (845) 777-7585.\n\nHup Up Attractions, We appreciate your business with us.",
    );
  });
  it("the Owner's words from Settings > Wording are what goes out; a text without {link} or {number} is refused", async () => {
    await saveSetting(WORD_KEY("invoice.emailSubject") as never, "Your Hup Up Attractions invoice #{number}" as never, null, "test");
    clearWordsCache();
    await loadWords();
    expect(INVOICE_EMAIL_DRAFT.subject("INV-1002")).toBe("Your Hup Up Attractions invoice #1002");
    expect(checkWords("invoice.emailBody", "Here is your invoice.")).toBeTruthy();
    expect(checkWords("invoice.emailSubject", "Your invoice")).toBeTruthy();
    expect(checkWords("invoice.emailBody", "Invoice #{number}: {link}")).toBeNull();
  });
});
