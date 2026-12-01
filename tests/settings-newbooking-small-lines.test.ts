import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Settings plan, "Not editable yet" (Hark for Abraham, Dec 1, 2026): New booking's smaller lines (tax exempt, hold
   length, billing address) are in Settings > Wording, and the size of the "N available" number is a setting (large, as
   before). The default words are exactly the ones on the screen before, so nothing changes until the Owner edits them. */
import { WORD_DEFS } from "@/lib/customer-words";
import { configDef } from "@/lib/config-registry";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { EXEMPT_EXPLAIN } from "@/lib/tax-exempt-words";
import { BILLING_EXPLAIN, BILLING_SAME_AS_DELIVERY, BILLING_SAME_AS_HOME } from "@/lib/billing-address";
import { NOT_EDITABLE_YET } from "@/lib/settings-not-editable";

const text = (id: string) => WORD_DEFS.find((d) => d.id === id)?.text;

describe("New booking's smaller lines are editable", () => {
  it("each line is in Wording with the words the screen had before", () => {
    expect(text("newbooking.taxExempt")).toBe("Tax Exempt"); // Title Case labels (live, Dec 1)
    expect(text("newbooking.taxExemptExplain")).toBe(EXEMPT_EXPLAIN);
    expect(text("newbooking.exemptNumber")).toBe("Exempt Organization Number (6 Digits)");
    expect(text("newbooking.exemptFile")).toBe("Certificate (PDF or Photo)");
    expect(text("newbooking.holdLength")).toBe("For How Long");
    expect(text("newbooking.holdExact")).toBe("Until a Date and Time");
    expect(text("newbooking.billingDelivery")).toBe(BILLING_SAME_AS_DELIVERY);
    expect(text("newbooking.billingHome")).toBe(BILLING_SAME_AS_HOME);
    expect(text("newbooking.billingExplain")).toBe(BILLING_EXPLAIN);
  });

  it("the form uses them (and the page passes them), the order page's billing boxes keep their words", () => {
    const form = readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8");
    for (const k of ["taxExempt", "taxExemptExplain", "exemptNumber", "exemptFile", "holdLength", "holdExact", "billingDelivery", "billingHome", "billingExplain"]) {
      expect(form).toContain(`w("${k}"`);
      expect(readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8")).toContain(`"${k}"`);
    }
    expect(readFileSync("src/components/staff/BillingAddressBoxes.tsx", "utf8")).toContain("props.words?.delivery || BILLING_SAME_AS_DELIVERY");
  });

  it("the available number size is a setting, large by default (as before)", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).posAvailableSize).toBe("large");
    expect(configDef("posAvailableSize")).toMatchObject({ mode: "edit", type: "choice", choices: ["large", "medium", "small"], default: "large" });
    expect(configDef("posAvailableSize")?.explain).not.toBeNull();
    const form = readFileSync("src/app/admin/(app)/pos/PosForm.tsx", "utf8");
    expect(form).toContain('"text-xl font-black sm:text-2xl"'); // large: the same classes as before
  });

  it("New booking is off the Not Editable Yet list", () => {
    expect(NOT_EDITABLE_YET.some((n) => n.area === "New booking")).toBe(false);
  });
});
