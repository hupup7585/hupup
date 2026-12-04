import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PROMPTS } from "@/lib/ivr/prompts";
import { RECORDING_USAGE } from "@/lib/recording-usage.generated";

/* PH-08 (Dec 2, 2026): the day word in yomtov_cutoff_saved. Answered by the closing line (Abraham, Dec 1, 2026,
   11:35 PM to 11:46 PM ET): it replaced the saved-items lines, so yomtov_cutoff_saved never plays. The Yom Tov closing
   line says the real weekday and date from the calendar ({date}, weekday month ordinal), never a fixed "Thursday". */
describe("PH-08: Yom Tov cut-off day word", () => {
  it("yomtov_cutoff_saved is played nowhere", () => {
    // P18 (Dec 3, 2026): recording-slots.ts only names it to keep the master words off the recording list
    expect(((RECORDING_USAGE as Record<string, unknown[]>).yomtov_cutoff_saved ?? []).filter((u) => !String(JSON.stringify(u)).includes("recording-slots"))).toEqual([]);
    expect(readFileSync("src/lib/ivr/flow.ts", "utf8")).not.toContain('"yomtov_cutoff_saved"');
  });
  it("the Yom Tov closing line takes its date from the calendar, never a fixed weekday", () => {
    expect(PROMPTS.yt_closing_line.text).toContain("{date}");
    expect(PROMPTS.yt_closing_line.text).not.toMatch(/Thursday|Monday|Sunday/);
    expect(readFileSync("src/lib/ivr/flow.ts", "utf8")).toContain("${reopenDay(end)}${long.slice(long.indexOf(\",\"))}");
  });
});
