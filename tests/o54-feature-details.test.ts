import { describe, expect, it, vi } from "vitest";

/* O54 (Phase 1): Beta, depends on, last switched (who and when) and roll back on the Feature Switches list. Off = today. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { featureDetails, isBeta } from "@/lib/feature-details";
import type { FeatureSwitch } from "@/lib/feature-switches";

describe("O54 feature details", () => {
  it("off by default, and the page only reads them while on", () => {
    expect(SETTING_DEFAULTS.featureDetailsOn).toBe(false);
    const page = readFileSync("src/app/admin/(app)/config/page.tsx", "utf8");
    // Dec 3, 2026: the Feature Switches table on All Settings is Admin's (WF-12-5: stage, depends on, cost, approval date); O54's columns there were a duplicate and are not read by the page
    expect(page).toContain("featureRows(live");
  });
  it("Beta for preview or test-only states", () => {
    expect(isBeta("Owner preview only")).toBe(true);
    expect(isBeta("Owner test numbers only")).toBe(true);
    expect(isBeta("On")).toBe(false);
  });
  it("last switched comes from the settings history, with who published it", async () => {
    const [u] = await db.insert(schema.adminUsers).values({ name: "Test Owner", phone: "+15550000054", role: "owner" } as never).returning();
    await db.insert(schema.configVersions).values({ key: "joinInviteOn", value: { v: true }, status: "live", publishedBy: u.id, publishedAt: new Date("2026-12-01T17:00:00Z") });
    const list: FeatureSwitch[] = [
      { id: "join_invite", label: "JOIN", state: "On", waitsFor: "", settingKey: "joinInviteOn" },
      { id: "code_only", label: "Code", state: "Preview only", waitsFor: "" },
    ];
    const d = await featureDetails(list);
    expect(d.join_invite).toMatchObject({ beta: false, changedBy: "Test Owner", rollBack: true });
    expect(d.join_invite.changedAt?.toISOString()).toBe("2026-12-01T17:00:00.000Z");
    expect(d.code_only).toMatchObject({ beta: true, changedAt: null, rollBack: false, dependsOn: [] });
  });
});
