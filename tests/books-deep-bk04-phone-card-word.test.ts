import { describe, expect, it, vi } from "vitest";

/* Books deep check BK-04 (Dec 3, 2026): the name for card payments by phone. As today: the code on statements and
   "Sola (phone)" in reports. A chosen name shows in reports at once and on statements once Abraham approves it; the
   invoice never shows a method. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { addEntry } from "@/lib/books";
import { saveSetting } from "@/lib/settings";
import { entriesBetween, methodLabel, paymentsByMethod } from "@/lib/books-reports";
import { createDoc, issueDoc, statement, statementMethod } from "@/lib/invoices";

async function setup() {
  const d = await createDoc({ kind: "invoice", customerName: "Phone Family", issueDate: "2027-02-01", termsDays: 0, lines: [{ description: "Rental", qty: 1, unitCents: 5000 }] } as never, null);
  await issueDoc(d.id, null);
  await addEntry({ entryDate: "2027-02-02", kind: "income", amountCents: 5000, method: "sola_phonepay", invoiceId: d.id } as never, null);
}

describe("name for card payments by phone", () => {
  it("as today", async () => {
    await setup();
    const e = await entriesBetween("2027-02-02", "2027-02-02");
    expect(methodLabel(e[0])).toBe("Sola (phone)");
    expect((await statement("Phone Family")).some((r) => r.what === "Payment (sola_phonepay)")).toBe(true);
  });

  it("each choice: reports at once; statements once approved", async () => {
    for (const [v, word] of [["cardByPhone", "Card by phone"], ["cardPhone", "Card (phone)"], ["solaPhonePay", "Sola PhonePay"]] as const) {
      await saveSetting("booksPhoneCardWord", v);
      const e = await entriesBetween("2027-02-02", "2027-02-02");
      expect(Object.keys(paymentsByMethod(e, "day").rows[0].byMethod)).toEqual([word]);
      expect((await statement("Phone Family")).some((r) => r.what === "Payment (sola_phonepay)")).toBe(true);
      expect((await statement("Phone Family", false, true)).some((r) => r.what === `Payment (${word})`)).toBe(true);
    }
  });

  it("my own name", async () => {
    await saveSetting("booksPhoneCardWord", "custom");
    await saveSetting("booksPhoneCardCustom", "Card over the phone");
    const e = await entriesBetween("2027-02-02", "2027-02-02");
    expect(methodLabel(e[0])).toBe("Card over the phone");
    expect(statementMethod("sola_phonepay", true, "")).toBe("sola_phonepay");
  });

  it("the invoice shows no payment method", () => {
    expect(readFileSync("src/components/InvoiceDocument.tsx", "utf8")).not.toMatch(/statementMethod|methodLabel|\.method\b/);
  });
});
