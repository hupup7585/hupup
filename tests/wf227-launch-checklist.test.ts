import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { launchChecklist } from "../scripts/handover-docs-lib";

/* WF-227: the Owner's launch checklist, generated from the code (docs/handover/launch-checklist.md). */
describe("launch checklist", () => {
  it("lists the approval areas, every unticked words approval and every switch that starts Off", async () => {
    const t = await launchChecklist();
    for (const a of ["Phone prompts (IVR)", "Sales tax", "Paid services", "Launch date"]) expect(t).toContain(a);
    expect(t).toContain("- [ ] contractEmailWordsApproved");
    expect(t).toContain("- [ ] calendarSyncOn");
    expect(t).toMatch(/- \[ \] bulkOrderTextsOn \(money or costs\)/);
    // CR-B163: the final handover check lists every key name, every service in use and every timed job
    expect(t).toContain("## Final Handover Check (CR-B163)");
    const { JOB_LIST } = await import("@/lib/job-settings");
    for (const j of JOB_LIST) expect(t).toContain(`- [ ] ${j.name}\n`);
    expect(t).toMatch(/- \[ \] DATABASE_URL\n/);
  });
  it("the file in the repo is current", async () => {
    expect(readFileSync("docs/handover/launch-checklist.md", "utf8")).toBe(await launchChecklist());
  });
});
