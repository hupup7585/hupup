import { describe, expect, it, vi } from "vitest";

/* Phone Line (Dec 3, 2026): payLinkReopenRule = next_working_day would contradict the approved phone closing line
   ("the link will open right after Shabbes"), so Admin refuses to publish it until the phone's line for it is approved.
   q21 (today) still publishes; the next_working_day code path stays built (pay-link-reopen-rule-both-ways.test.ts). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveDraft, publishDraft } from "@/lib/config-versions";
import { NEXT_WORKING_DAY_PHONE_SLOTS, nextWorkingDayPhoneReady, reopenRuleRefusal } from "@/lib/pay-link-reopen-guard";
import { getSettings } from "@/lib/settings";

describe("pay link reopen: next_working_day waits for the phone's closing line", () => {
  it("refuses next_working_day while no approved phone line exists; nothing changes", async () => {
    const d = await saveDraft("payLinkReopenRule", "next_working_day", null, "test");
    await expect(publishDraft("payLinkReopenRule", d.id, null)).rejects.toThrow(/cannot be turned on yet/);
    expect((await getSettings()).payLinkReopenRule).toBe("q21");
  });

  it("unlocks only for the named slot once it is approved", () => {
    expect([...NEXT_WORKING_DAY_PHONE_SLOTS]).toEqual(["closing_line_nwd", "yt_closing_line_nwd"]);
    expect(nextWorkingDayPhoneReady(new Set(["anything"]))).toBe(false);
    expect(nextWorkingDayPhoneReady(new Set(["closing_line_nwd"]))).toBe(false); // the Yom Tov line too
    expect(nextWorkingDayPhoneReady(new Set(["closing_line_nwd", "yt_closing_line_nwd"]))).toBe(true);
    expect(reopenRuleRefusal("next_working_day", new Set(["closing_line_nwd", "yt_closing_line_nwd"]))).toBeNull();
    expect(reopenRuleRefusal("q21")).toBeNull();
    expect(reopenRuleRefusal("next_working_day")).toMatch(/Nothing changed/);
  });

  it("the refusal is written text with Shabbos, no contractions", () => {
    const t = reopenRuleRefusal("next_working_day") ?? "";
    expect(t).toContain("Shabbos");
    expect(t).not.toMatch(/n't\b|'(re|ll|ve|d)\b|\b(it|that|there|what)'s\b/i);
  });
});
