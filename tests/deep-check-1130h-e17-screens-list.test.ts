import { describe, expect, it } from "vitest";
import { SCREENS, SCREEN_BY_CHOICE } from "@/lib/ivr/screens";
import { protectedKeys } from "@/lib/ivr/menu-editor";
import { PROMPTS } from "@/lib/ivr/prompts";

/* Deep check Nov 30, 2026 21:00 E17 (Admin phone screens): two payment key steps were on no screen, and the
   pay-approved-text screen listed two lines nothing plays (phonepay_approved_text, pay_approved_optin) instead of the
   three it plays. The payment steps are listed and protected (their keys stay as built). */
describe("E17 phone screens list", () => {
  it("pay-approved-text lists the lines its step plays", () => {
    expect(SCREENS["pay-approved-text"].lines).toEqual(["pay_approved_pickup_note", "pay_texted_receipt", "pay_confirm_offer"]);
    for (const k of SCREENS["pay-approved-text"].lines) expect(k in PROMPTS).toBe(true);
  });
  it("pay-confirm-how and pay-unconfirmed are listed with their keys, and protected", () => {
    expect(SCREEN_BY_CHOICE["pay-confirm-how-choice"]).toBe("pay-confirm-how");
    expect(SCREEN_BY_CHOICE["pay-unconfirmed-key"]).toBe("pay-unconfirmed");
    expect(SCREENS["pay-confirm-how"].keys).toBe("123");
    expect(SCREENS["pay-unconfirmed"].keys).toBe("1");
    expect(protectedKeys("pay-confirm-how")).toBe("0123456789");
    expect(protectedKeys("pay-unconfirmed")).toBe("0123456789");
  });
});
