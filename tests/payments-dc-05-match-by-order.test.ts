import { describe, expect, it } from "vitest";
import { classifyTry, invoiceIsOrderNumber, type SolaTxn } from "@/lib/sola-phonepay";
import { SETTING_DEFAULTS } from "@/lib/settings";

/*
 * Payments deep check (Dec 2, 2026) item 5: phonePayMatchByOrder (Off). With the order number keyed to Sola ({order}
 * in the PhonePay digits), Sola's Invoice "1438" makes the charge this caller's even when a second caller pays the
 * same amount at the same moment (the music path shows our hotline number, never the caller's).
 */
const at = new Date("2027-03-10T15:00:30Z");
const t = (ref: string, invoice: string | null, cents = 23000): SolaTxn => ({ refNum: ref, amountCents: cents, at, invoice, last4: "1111", cardType: "Visa", approved: true, command: "cc:sale" });
const want = { amountCents: 23000, from: new Date("2027-03-10T15:00:00Z"), to: new Date("2027-03-10T15:02:00Z"), phone: "+18455550100" };

describe("Payments deep check item 5: match by order number", () => {
  it("Off by default", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).phonePayMatchByOrder).toBe(false);
  });

  it("today (no order number): two same-amount charges with our hotline number are not certain", () => {
    const txns = [t("A", "8457777585"), t("B", "8457777585")];
    expect(classifyTry(txns, want, new Set()).kind).toBe("ambiguous");
  });

  it("on: Invoice 1438 matches order 1438 even with a second same-amount caller", () => {
    const txns = [t("MINE", "1438"), t("OTHER", "1439"), t("HOTLINE", "8457777585")];
    const c = classifyTry(txns, { ...want, orderNumber: "1438" }, new Set());
    expect(c.kind).toBe("paid");
    expect(c.paid?.refNum).toBe("MINE");
    expect(c.byPhone).toBe(true);
    expect(c.byOrder).toBe(true);
  });

  it("on, but Sola did not carry the order number: same as today", () => {
    const txns = [t("A", "8457777585"), t("B", "8457777585")];
    expect(classifyTry(txns, { ...want, orderNumber: "1438" }, new Set()).kind).toBe("ambiguous");
  });

  it("review fix: a payment link or POS sale (HU-1438) for another amount is never taken for the caller's charge", () => {
    // a partial payment by link for order 1438 lands in the same minutes as the caller's phone try
    const txns = [t("LINK", "HU-1438", 10000), t("MINE", "1438")];
    const c = classifyTry(txns, { ...want, orderNumber: "1438" }, new Set());
    expect(c.kind).toBe("paid");
    expect(c.paid?.refNum).toBe("MINE");
    expect(c.wrong.map((x) => x.refNum)).not.toContain("LINK");
    // and with only the link sale there, nothing is the caller's: no wrong amount to void
    const only = classifyTry([t("LINK", "HU-1438", 10000)], { ...want, orderNumber: "1438" }, new Set());
    expect(only.wrong.map((x) => x.refNum)).not.toContain("LINK");
  });

  it("the order number is the whole Invoice (never with the link's prefix), never part of a phone number", () => {
    expect(invoiceIsOrderNumber("1438", "1438")).toBe(true);
    // review fix (Dec 3, 2026): HU-1438 is the payment link and staff POS invoice, never the caller's phone charge
    expect(invoiceIsOrderNumber("HU-1438", "1438")).toBe(false);
    expect(invoiceIsOrderNumber("HUP-1438", "1438")).toBe(false);
    expect(invoiceIsOrderNumber("8455551438", "1438")).toBe(false);
    expect(invoiceIsOrderNumber("14380", "1438")).toBe(false);
    expect(invoiceIsOrderNumber("", "1438")).toBe(false);
  });
});
