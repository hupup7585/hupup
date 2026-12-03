import { describe, expect, it } from "vitest";
import { receiptLastLine } from "@/lib/phone-receipt";

/* WB-48 (Dec 2, 2026): the receipt's last line; default "due" = today. */
const T = "Castle: $200.00\n\nTotal due: $200.00";
describe("WB-48: receipt last line", () => {
  it("due (default): unchanged", () => expect(receiptLastLine(T, "due", true)).toBe(T));
  it("paid: Total paid when paid in full; a balance left keeps Total due", () => {
    expect(receiptLastLine(T, "paid", true)).toBe("Castle: $200.00\n\nTotal paid: $200.00");
    expect(receiptLastLine(T, "paid", false)).toBe(T);
  });
  it("both: Total due then Total paid", () => expect(receiptLastLine(T, "both", true)).toBe(`${T}\nTotal paid: $200.00`));
});
