import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { amountPrefill } from "@/lib/pos-amount";

/* Deep check Nov 27, 9:00 AM, P27: New booking's "Amount received" box was overwritten with the full total whenever the
   live quote came back (address, phone, quantities), so a $150 cash deposit typed by staff was recorded as paid in full
   ($334.38 cash in Books that was never taken). Now a typed amount is kept; "Book it" waits while the quote updates. */
describe("deep check 09:00 P27: Amount received", () => {
  it("cash or check: filled with the quoted total (or the items total before the quote)", () => {
    expect(amountPrefill("cash", false, 33438, 20000)).toBe("334.38");
    expect(amountPrefill("check", false, null, 20000)).toBe("200.00");
  });
  it("an amount staff typed is never overwritten by a later quote", () => {
    expect(amountPrefill("cash", true, 33438, 20000)).toBeNull();
  });
  it("other payment methods: the box is left alone", () => {
    expect(amountPrefill("link", false, 33438, 20000)).toBeNull();
    expect(amountPrefill("delivery", false, 33438, 20000)).toBeNull();
  });
  it("the form uses the rule, marks a typed amount, starts again on a new payment method, and uses the server's price when the quote is still loading", () => {
    const f = readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8");
    expect(f).toContain("amountPrefill(payment, amountTyped, fullTotal, total)");
    expect(f).toContain('onChange={(e) => (setAmountTyped(true), set("amountPaid")(e))}');
    expect(f).toContain("useEffect(() => setAmountTyped(false), [payment]);");
    // Book It fix (Abraham, Dec 2, 2026): Book It no longer waits for the quote; a click while it loads asks the server
    expect(f).toContain("if (quoting && !amountTyped && (payment === \"cash\" || payment === \"check\"))");
    expect(f).toContain("...form, amountPaid, payment,");
  });
});
