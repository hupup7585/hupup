import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { titleCase } from "@/lib/title-case";
import { ADD_TIME_WORDS } from "@/lib/late-payment";

/* Deep check Nov 30, 11:58 AM ET, B20: buttons in Title Case (Abraham, Nov 29, 4:21 PM; capitals guide, Nov 30): the
   sign-up buttons while sending and the payment link's add-time button. Capitals only, the words unchanged. */
describe("deep check 11:58 B20", () => {
  it("Signing Up... on both sign-up forms", () => {
    for (const f of ["src/components/site/StayInformed.tsx", "src/app/text-alerts/SignUpForm.tsx"]) expect(readFileSync(f, "utf8")).not.toContain("Signing up...");
  });
  it("the add-time button reads Need More Time? Add 3 Minutes", () => {
    expect(titleCase(ADD_TIME_WORDS(3))).toBe("Need More Time? Add 3 Minutes");
    expect(readFileSync("src/app/pay/[orderId]/page.tsx", "utf8")).toContain("titleCase(ADD_TIME_WORDS(t.add))");
  });
});
