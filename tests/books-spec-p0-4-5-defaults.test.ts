import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { BOOKS_OPTIONS } from "@/lib/books-options";

/*
 * Books Spec P0-4 (money movement off by default) and P0-5 (no stored full card numbers, CVV or bank passwords).
 */
describe("Books Spec P0-4, P0-5", () => {
  it("every Books money or approval option starts at today's safe choice", () => {
    const first = (k: string) => BOOKS_OPTIONS.find((o) => o.key === k)!.choices![0].value;
    // "" = the Owner approves every refund (rule 4); guard, register, statements and suggestions off
    for (const k of ["booksRefundApproval", "booksMoneyGuard", "booksPaidServices", "booksReconciliation", "booksMatchSuggestions", "booksDepositRecognition", "booksMoneyExceptions", "booksMoneyDashboard", "booksBookkeeperRole"]) expect(first(k), k).toBe("");
  });
  it("no table keeps a full card number, CVV or bank password", () => {
    expect(readFileSync("src/lib/db/schema.ts", "utf8")).not.toMatch(/\b(cvv|cvc|card_number|cardNumber|bank_password|bankPassword)\b/i);
  });
});
