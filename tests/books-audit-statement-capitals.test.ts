import { describe, expect, it } from "vitest";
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
