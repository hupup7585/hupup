import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { RETIRED_PROMPTS } from "@/lib/ivr/prompts";

/* Hotline Deep Check A item 60 (Dec 2026): a line marked retired (Admin shows it as "Not used") while the phone still
   plays it: second_laser (a laser set whose name gives no 6 or 4 size). A line the call flow speaks is never retired.
   The caller-phone step and the spoken email / directions steps still name their old lines in code, but no call reaches
   them any more (the address and email are asked in steps), so those lines stay retired, as Abraham set. */
const DEAD_STEPS = new Set(["phone_confirm", "phone_enter", "phone_bad", "ask_email", "ask_email_required", "ask_directions"]);
describe("item 60: no line the phone speaks is shown as Not used", () => {
  const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
  const spoken = new Set<string>();
  for (const m of flow.matchAll(/\b(?:sp|spLine|heldLine|spPreviewDraft)\(\s*[a-z]+\s*,\s*ctx\s*,\s*"([a-z0-9_]+)"/g)) spoken.add(m[1]);
  for (const m of flow.matchAll(/\bprompt:\s*"([a-z0-9_]+)"/g)) spoken.add(m[1]);
  for (const m of flow.matchAll(/"([a-z0-9_]+)"\s*:\s*spec\.prompt/g)) spoken.add(m[1]);
  // a line picked by a condition inside the speaking call, e.g. sp(g, ctx, kind === "laser" ? "second_laser" : "second_paddle")
  for (const m of flow.matchAll(/\bsp\(\s*[a-z]+\s*,\s*ctx\s*,[^"\n]*\?\s*"([a-z0-9_]+)"\s*:\s*"([a-z0-9_]+)"/g)) (spoken.add(m[1]), spoken.add(m[2]));
  it("second_laser (still played) is not retired", () => {
    expect(RETIRED_PROMPTS.has("second_laser")).toBe(false);
  });
  it("every line spoken by name in the call flow is not retired", () => {
    expect([...spoken].filter((k) => RETIRED_PROMPTS.has(k) && !DEAD_STEPS.has(k))).toEqual([]);
  });
});
