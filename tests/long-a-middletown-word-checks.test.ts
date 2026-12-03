import { describe, expect, it } from "vitest";
import { checkA11yStatement } from "@/lib/a11y-statement";
import { checkInquiryWords } from "@/lib/inquiry-copy";
import { checkFaqWords } from "@/lib/faq";
import { configDef } from "@/lib/config-registry";

/* Long list A (Dec 3, 2026): every new website words box refuses Middletown (served but never shown on the website). */
describe("Middletown is refused in every new website words box", () => {
  it("statement, inquiry, FAQ page and price words", () => {
    expect(checkA11yStatement("We serve Middletown too.")).toMatch(/Middletown/);
    expect(checkInquiryWords("send: Send to Middletown")).toMatch(/Middletown/);
    expect(checkFaqWords("title: Middletown questions")).toMatch(/Middletown/);
    for (const k of ["sitePriceCallWords", "sitePriceFromWord"]) {
      expect(configDef(k)!.rule!("Middletown" as never)).toMatch(/Middletown/);
      expect(configDef(k)!.rule!("From" as never)).toBeNull();
    }
  });
});
