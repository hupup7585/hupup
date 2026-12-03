import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { GUIDES } from "@/lib/guides.generated";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

/* Plan O30, O31, O64 (Dec 3, 2026): the incident plan, outage guide and safety switches are in Admin > Guides. */
describe("plan O30: Admin guides", () => {
  it("the three guides come from docs/handover, word for word", () => {
    expect(Object.keys(GUIDES)).toEqual(["incident-plan", "outage-guide", "safety-switches"]);
    expect(GUIDES["incident-plan"]).toBe(readFileSync("docs/handover/incident-plan.md", "utf8"));
    expect(GUIDES["outage-guide"]).toBe(readFileSync("docs/handover/outage-guide.md", "utf8"));
  });
  it("Owner and Secretary only; the backup contact is blank (Abraham only) until set", () => {
    const page = readFileSync("src/app/admin/(app)/guides/page.tsx", "utf8");
    expect(page).toContain('requireStaff(["owner", "secretary"])');
    expect(SETTING_DEFAULTS.incidentBackupContact).toBe("");
    expect(configDef("incidentBackupContact")?.mode).toBe("edit");
    expect(readFileSync("src/lib/settings-tiles.ts", "utf8")).toContain('"/admin/guides"');
  });
});
