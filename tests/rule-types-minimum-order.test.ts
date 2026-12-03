import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { dollarsToCents, minOrderProblem } from "@/lib/order-thresholds";

/* Main plan row 24, WF-33 / CR-14 minimum order: already built (WF-6-8, src/lib/order-thresholds.ts, switch minOrderOn,
   Off, New Booking only). Acceptance only: Off = every order books, as today; On = only orders under the amount are
   refused, at the amount itself they book. */
describe("minimum order (exists): acceptance", () => {
  it("Off by default, Owner only (Payments)", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).minOrderOn).toBe(false);
    expect(configDef("minOrderOn")?.group).toBe("Payments");
  });
  it("Off: nothing is refused, even with an amount typed", () => {
    expect(minOrderProblem({ minOrderOn: false, minOrderDollars: "150" }, 100)).toBeNull();
  });
  it("On: only orders under the amount are refused", () => {
    const s = { minOrderOn: true, minOrderDollars: "$150" };
    expect(dollarsToCents("$150")).toBe(15000);
    expect(minOrderProblem(s, 14999)).toBe("Not booked. The rentals come to $149.99; the minimum order is $150.00.");
    expect(minOrderProblem(s, 15000)).toBeNull();
    expect(minOrderProblem({ minOrderOn: true, minOrderDollars: "" }, 100)).toBeNull();
  });
  it("New Booking checks it before booking", () => {
    const src = readFileSync("src/app/admin/(app)/pos/actions.ts", "utf8");
    expect(src.indexOf("minOrderProblem")).toBeGreaterThan(0);
    expect(src.indexOf("minOrderProblem")).toBeLessThan(src.indexOf("createOrderWithItems({"));
  });
});
