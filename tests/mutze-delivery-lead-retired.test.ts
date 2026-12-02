import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Hark for Abraham (Dec 1, 2026): the phone no longer plays mutze_delivery_lead; it says saturday_mutze_notice
   (Abraham's 12:58 AM final). Admin no longer offers it as a slot to record: it is a retired line, shown as "Not used"
   on Hotline prompts and as Legacy in the recording library, with its words and any recording kept for the record. */
import { PROMPTS, RETIRED_PROMPTS } from "@/lib/ivr/prompts";
import { recordingLibrary } from "@/lib/recording-library";
import { lineStatus } from "@/lib/prompt-status";

describe("mutze_delivery_lead is retired (the phone says saturday_mutze_notice)", () => {
  it("nothing in the phone flow plays it; saturday_mutze_notice is the line in use", () => {
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).not.toContain("mutze_delivery_lead");
    expect(flow).toContain("saturday_mutze_notice");
  });
  it("Admin lists it as a retired line, kept with its words (never deleted)", () => {
    expect(RETIRED_PROMPTS.has("mutze_delivery_lead")).toBe(true);
    expect(PROMPTS.mutze_delivery_lead.text).toBe("We will deliver your rental on Mutze Shabbes, starting about two and a half hours after the zman, at {time}.");
    const e = recordingLibrary().find((x) => x.key === "mutze_delivery_lead")!;
    expect(e.kind).toBe("legacy");
    expect(e.unused).toBe(false); // legacy, not an "unused" line waiting for a decision
    expect(lineStatus("mutze_delivery_lead" as never, {} as never).status).toBe("Not used");
    expect(RETIRED_PROMPTS.has("saturday_mutze_notice")).toBe(false);
  });
});
