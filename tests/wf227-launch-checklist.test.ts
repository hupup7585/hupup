import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { launchChecklist } from "../scripts/handover-docs-lib";

/* WF-227: the Owner's launch checklist, generated from the code (docs/handover/launch-checklist.md). */
describe("launch checklist", () => {
  it("lists the approval areas, every unticked words approval and every switch that starts Off", async () => {
    const t = await launchChecklist();
    for (const a of ["Phone prompts (IVR)", "Sales tax", "Paid services", "Launch date"]) expect(t).toContain(a);
    expect(t).toContain("- [ ] upsellWordsApproved");
    expect(t).toContain("- [ ] calendarSyncOn");
    expect(t).toMatch(/- \[ \] shiftRemindersOn \(money or costs\)/);
  });
  it("the file in the repo is current", async () => {
    expect(readFileSync("docs/handover/launch-checklist.md", "utf8")).toBe(await launchChecklist());
  });
});
