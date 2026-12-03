import { describe, expect, it } from "vitest";
import { areaLineFor, checkAreaLine } from "@/lib/area-line";

/* WB-39 (Dec 2, 2026): the line under the Service Area towns; default = today's. */
describe("WB-39: Service Area line", () => {
  it("kept (default): today's line", () => expect(areaLineFor({})).toBeNull());
  it("removed: only the delivery fee line", () => expect(areaLineFor({ siteAreaLineMode: "removed" })).toBe("Delivery fee applies, call for pricing."));
  it("own: Abraham's line, today's until he writes it; never Middletown", () => {
    expect(areaLineFor({ siteAreaLineMode: "own" })).toBeNull();
    expect(areaLineFor({ siteAreaLineMode: "own", siteAreaLineOwn: "We deliver all over the area." })).toBe("We deliver all over the area.");
    expect(checkAreaLine("Also Middletown")).toMatch(/Middletown/);
  });
});
