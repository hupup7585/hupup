import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { GUIDES } from "@/lib/guides.generated";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

/* Plan O30, O31, O64 (Dec 3, 2026): the incident plan, outage guide and safety switches are in Admin > Guides. */
describe("plan O30: Admin guides", () => {
  it("the three guides come from docs/handover, word for word", () => {
    expect(Object.keys(GUIDES)).toEqual(["incident-plan", "outage-guide", "safety-switches", "owner-guide", "office-staff-guide", "driver-guide", "admin-setup-guide", "training-walkthrough", "releases-and-branches"]);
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
  it("WF-220, CR-B159, CR-B162, CR-B16: the owner, office, driver and setup guides, the training script and the release notes", async () => {
    for (const id of ["owner-guide", "office-staff-guide", "driver-guide", "admin-setup-guide", "training-walkthrough", "releases-and-branches"]) expect(GUIDES[id].length, id).toBeGreaterThan(400);
    expect(GUIDES["driver-guide"]).toMatch(/never see or discuss prices/);
    const driver = readFileSync("src/app/admin/driver-guide/page.tsx", "utf8");
    expect(driver).toContain('requireStaff(["owner", "secretary", "delivery"])');
    expect(readFileSync("src/app/admin/deliveries/page.tsx", "utf8")).toContain('href="/admin/driver-guide"');
    // release tags: printing only unless --apply; never pushes
    const tag = readFileSync("scripts/release-tag.mjs", "utf8");
    expect(tag).toContain('process.argv.includes("--apply")');
    expect(tag).not.toMatch(/"push"/);
    const { releaseTagName } = await import("../scripts/release-tag.mjs");
    expect(releaseTagName(new Date("2026-12-04T01:46:00Z"))).toBe("release-2026-12-03-2046");
  });
});
