import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* New plan WF-12-5 / WF-12-7 (Dec 3, 2026): the feature list shows stage, depends on, cost and approval date; with the
 * Owner's switch paidNeedsApprovalOn (default Off) a paid feature is not turned on without its approval date. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { featureRows, stageOf } from "@/lib/feature-switches";
import { checkApprovals, paidApprovalRefusal, parseApprovals } from "@/lib/feature-approvals";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { sensitiveRefusal } from "@/lib/switch-guard";

const form = (o: Record<string, string> = {}) => ({ get: (k: string) => o[k] ?? null });

describe("WF-12-5 feature list columns", () => {
  it("stage: On, Beta for preview and test-only, else Off", () => {
    expect(stageOf("On")).toBe("On");
    expect(stageOf("Owner preview only")).toBe("Beta");
    expect(stageOf("Owner test numbers only")).toBe("Beta");
    expect(stageOf("Saved, not used yet")).toBe("Beta");
    expect(stageOf("Off")).toBe("Off");
  });
  it("paid features say so, with the approval date or Not approved; dependencies by name", () => {
    const rows = featureRows({ ...(SETTING_DEFAULTS as unknown as Record<string, unknown>), featureApprovals: "googleLiveVoice = 2026-12-10" });
    expect(rows.find((r) => r.id === "google_voice")).toMatchObject({ cost: "Costs money", approvedOn: "2026-12-10" });
    expect(rows.find((r) => r.id === "call_recording")).toMatchObject({ cost: "Costs money", approvedOn: "Not approved" });
    expect(rows.find((r) => r.id === "stripe_phone_pay")).toMatchObject({ cost: "Costs money" });
    expect(rows.find((r) => r.id === "join_invite")).toMatchObject({ cost: "Free", approvedOn: "" });
    expect(rows.find((r) => r.id === "sola_listen")?.dependsOn).toEqual(["Card payment by phone (Sola)"]);
  });
  it("the page shows the new columns", () => {
    const src = readFileSync("src/app/admin/(app)/config/page.tsx", "utf8");
    for (const h of ["Stage", "Depends On", "Cost", "Approved"]) expect(src).toContain(`<th className="th">${h}</th>`);
  });
});

describe("WF-12-7 approval dates for paid features", () => {
  it("the Owner's list is checked line by line", () => {
    expect(parseApprovals("googleLiveVoice = 2026-12-10\ncallRecording=2027-01-02").dates.size).toBe(2);
    expect(checkApprovals("")).toBeNull();
    expect(checkApprovals("joinInviteOn = 2026-12-10")).toMatch(/not one of the switches that cost money/);
    expect(checkApprovals("googleLiveVoice = 2026-02-30")).toMatch(/not a real date/);
    expect(checkApprovals("googleLiveVoice 2026-12-10")).toMatch(/Line 1/);
  });
  it("Off by default: nothing new is refused", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).paidNeedsApprovalOn).toBe(false);
    expect(paidApprovalRefusal(SETTING_DEFAULTS as unknown as Record<string, unknown>, "googleLiveVoice", true)).toBeNull();
  });
  it("On: a paid switch without a date is refused; with a date, or turning off, or a free switch, is not", () => {
    const s = { paidNeedsApprovalOn: true, featureApprovals: "callRecording = 2026-12-01" };
    expect(paidApprovalRefusal(s, "googleLiveVoice", true)).toMatch(/costs money/);
    expect(paidApprovalRefusal(s, "googleLiveVoice", false)).toBeNull();
    expect(paidApprovalRefusal(s, "callRecording", true)).toBeNull();
    expect(paidApprovalRefusal(s, "liveRefundsOn", true)).toBeNull();
  });
  it("the safety check refuses first when the date is missing (On)", async () => {
    await saveSetting("paidNeedsApprovalOn" as never, true as never);
    try {
      expect(await sensitiveRefusal(null, "googleLiveVoice", true, form())).toMatch(/costs money/);
      expect(await sensitiveRefusal(null, "googleLiveVoice", false, form())).toBeNull();
    } finally {
      await saveSetting("paidNeedsApprovalOn" as never, false as never);
    }
    // Off: back to the code and typed words check only
    expect(await sensitiveRefusal(null, "googleLiveVoice", true, form())).not.toMatch(/costs money/);
  });
});
