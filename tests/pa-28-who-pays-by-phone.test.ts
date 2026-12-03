import { describe, expect, it } from "vitest";
import { phonePayOffered } from "@/lib/sola-phonepay";
import { SETTING_DEFAULTS } from "@/lib/settings";

/*
 * Payments open question PA-28 (Dec 2, 2026): who may pay by card on the phone. (a) default: as live today (the Only
 * test calls box unticked = every caller); (b) the box ticked = the test numbers; (c) solaPhonePayOwnerNumberOnly = the
 * Owner's own number only.
 */
const env = { SOLA_PHONEPAY_PIN: "1234", ADMIN_PHONE: "+18457777585" };
const base = { solaPhonePayOn: true, paymentTestNumbers: "+18457990925" };
const owner = "+18457777585";
const tester = "+18457990925";
const customer = "+18455550142";

describe("PA-28: who may pay by card on the phone", () => {
  it("(a) default: every caller (the box unticked, as live today)", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).solaPhonePayOwnerOnly).toBe(false);
    expect((SETTING_DEFAULTS as Record<string, unknown>).solaPhonePayOwnerNumberOnly).toBe(false);
    const s = { ...base, solaPhonePayOwnerOnly: false };
    expect([owner, tester, customer].map((c) => phonePayOffered(c, s, env))).toEqual([true, true, true]);
  });
  it("(b) the box ticked: the Owner and the test numbers only", () => {
    const s = { ...base, solaPhonePayOwnerOnly: true };
    expect([owner, tester, customer].map((c) => phonePayOffered(c, s, env))).toEqual([true, true, false]);
  });
  it("(c) the Owner's number only, whatever the box says", () => {
    for (const box of [true, false]) {
      const s = { ...base, solaPhonePayOwnerOnly: box, solaPhonePayOwnerNumberOnly: true };
      expect([owner, tester, customer].map((c) => phonePayOffered(c, s as never, env))).toEqual([true, false, false]);
    }
  });
});
