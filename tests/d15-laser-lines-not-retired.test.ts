import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PROMPTS, RETIRED_PROMPTS } from "@/lib/ivr/prompts";

/* Deep check Nov 30 5:58 PM D15: second_laser, laser_second_set and laser_third_set were listed "Not used" in Admin
 * (RETIRED_PROMPTS) while the phone still plays them (flow.ts added-second, a laser item with no 6 / 4 size). A line
 * the phone plays is never marked retired. */
const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
describe("D15: laser lines the phone plays are not marked retired", () => {
  it.each(["second_laser", "laser_second_set", "laser_third_set"])("%s is played and not retired", (k) => {
    expect(k in PROMPTS).toBe(true);
    expect(flow).toContain(`"${k}"`);
    expect(RETIRED_PROMPTS.has(k)).toBe(false);
  });
});
