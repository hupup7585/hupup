import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { titleCase } from "@/lib/title-case";

/* Deep check Nov 30 5:58 PM: D11 the pay page's "Already paid" badge and "Paid so far:" label were not Title Case (the
 * heading above says "Already Paid"); D12 addTimeProps() ran twice, so an add-time button could show empty when the
 * hold ended in between. Capitals only; no words changed. */
const page = readFileSync("src/app/pay/[orderId]/page.tsx", "utf8");
describe("D11 / D12: pay page", () => {
  it("D11: every breakdown label on the pay page goes through titleCase()", () => {
    expect(page).not.toMatch(/\{BREAKDOWN_LABELS\.(alreadyPaid|paidSoFar)\}/);
    expect(page).toContain("{titleCase(BREAKDOWN_LABELS.alreadyPaid)}");
    expect(page).toContain("{titleCase(BREAKDOWN_LABELS.paidSoFar)}");
    expect(titleCase("Already paid")).toBe("Already Paid");
    expect(titleCase("Paid so far")).toBe("Paid so Far");
  });
  it("D12: the add-time settings are worked out once per page", () => {
    expect(page.match(/addTimeProps\(id,/g)).toHaveLength(1);
  });
});
