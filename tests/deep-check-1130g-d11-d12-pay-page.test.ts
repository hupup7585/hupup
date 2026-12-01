import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check Nov 30, 2026 17:58 D11: the pay page's "Already paid" badge and "Paid so far:" line label were not in
   Title Case (the heading above said "Already Paid"); capitals only, through titleCase() (the texts and emails keep
   theirs). D12: addTimeProps() ran twice per page; a hold ending between the two showed an empty add-time button. The
   page-render test nov27-pay-labels checks the HTML. */
const src = readFileSync("src/app/pay/[orderId]/page.tsx", "utf8");
describe("D11 / D12 pay page", () => {
  it("the badge and the paid-so-far label go through titleCase()", () => {
    expect(src).toContain("{titleCase(BREAKDOWN_LABELS.alreadyPaid)}</span>");
    expect(src).toContain("{titleCase(BREAKDOWN_LABELS.paidSoFar)}: ");
  });
  it("the add-time offer is worked out once and the button shows only with it", () => {
    expect(src.match(/await addTimeProps\(/g)).toHaveLength(1);
    expect(src).toContain("{addTime && <AddTimeButton orderId={id} token={t!} {...addTime} />}");
  });
});
