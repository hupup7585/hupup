import { describe, expect, it } from "vitest";
import { isSaleTxn } from "@/lib/sola-phonepay";

/* Deep check Nov 30, 2026 17:58 D7: Sola's report checks (confirmFromSola, the sweep, the 5-minute watch, the phone-pay
   match) counted an authorization only as a card payment, so an order could be confirmed and booked with money never
   captured. An auth-only is never a payment; sales and the capture after an auth are. */
describe("D7 Sola auth-only is not a payment", () => {
  it("auth-only (any spelling) is not a sale", () => {
    for (const command of ["cc:authonly", "CC:AuthOnly", "cc:preauth", "authonly"]) expect(isSaleTxn({ command, voided: false, amountCents: 1000 }), command).toBe(false);
  });
  it("sales and captures still count; refunds and voids still do not", () => {
    for (const command of ["cc:sale", "CC:Sale", "check:sale", "cc:capture", null]) expect(isSaleTxn({ command, voided: false, amountCents: 1000 }), String(command)).toBe(true);
    for (const command of ["cc:refund", "cc:voidrefund", "cc:credit"]) expect(isSaleTxn({ command, voided: false, amountCents: 1000 }), command).toBe(false);
  });
  it("a charge made with an authorization code (cc:postauth) moves money and counts (Payments audit, Dec 3, 2026)", () => {
    for (const command of ["cc:postauth", "CC:PostAuth", "cc:splitcapture"]) expect(isSaleTxn({ command, voided: false, amountCents: 1000 }), command).toBe(true);
    for (const command of ["cc:auth-only", "cc:auth_only", "cc:pre-auth", "cc:voidrelease"]) expect(isSaleTxn({ command, voided: false, amountCents: 1000 }), command).toBe(false);
  });
});
