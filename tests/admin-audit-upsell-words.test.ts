import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { UPSELL_AT_CHECKOUT_DRAFT, draftWords, upsellPreviewWords } from "@/lib/marketing-extras";

/* Admin deep audit (Dec 4, 2026): the add-on suggestion words in the staff previews (Marketing page, order page) were fixed
   in the code. They are now the words on Settings, New Plan Words: the after-booking line is the after-sale add-on
   suggestion, the before-checkout line its own draft; the preview says draft until approved. */
const D = SETTING_DEFAULTS as Record<string, unknown>;
const rule = { item: "Castle", addon: "Cotton Candy Machine" };

describe("Admin deep audit: add-on suggestion words editable in Admin", () => {
  it("starts as the draft (the before-checkout line keeps today's words)", () => {
    expect(upsellPreviewWords(D, "atCheckout")).toEqual({ words: UPSELL_AT_CHECKOUT_DRAFT, approved: false });
    expect(upsellPreviewWords(D, "afterBooking")).toEqual({ words: String(D.afterSaleUpsellMessageWordsDraft), approved: false });
  });
  it("an edited draft shows in the preview; once approved, the approved copy", () => {
    const st = { ...D, upsellCheckoutLineWordsDraft: "Want the {addon} with your {item}?" };
    expect(draftWords(upsellPreviewWords(st, "atCheckout").words, rule)).toBe("Want the Cotton Candy Machine with your Castle?");
    expect(upsellPreviewWords({ ...st, upsellCheckoutLineWords: "Add the {addon}?" }, "atCheckout")).toEqual({ words: "Add the {addon}?", approved: true });
    expect(upsellPreviewWords({ ...D, afterSaleUpsellMessageWordsDraft: "" }, "afterBooking").words).toContain("{addon}"); // empty draft: today's words
  });
  it("both previews read the editable words, not the fixed lines", () => {
    for (const f of ["src/app/admin/(app)/marketing/page.tsx", "src/app/admin/(app)/orders/[id]/page.tsx"]) {
      const s = readFileSync(f, "utf8");
      expect(s).toContain("upsellPreviewWords(st,");
      expect(s).not.toMatch(/draftWords\((L|MK)\.UPSELL_/);
    }
    expect(readFileSync("src/app/admin/(app)/owner-settings/new-plan-words/page.tsx", "utf8")).toContain('["upsellCheckout",');
  });
});
