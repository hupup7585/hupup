import { describe, expect, it, vi } from "vitest";

/* Books deep check BK-07 (Dec 3, 2026) and decision B3 (Q58): the chart of accounts and opening cash are Owner only;
   after the accountant's approval they can be locked (typed unlock) or locked with no unlock. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { assertChartEditable } from "@/lib/books-chart-lock";

describe("chart and opening cash", () => {
  it("decided: Owner only, approved or not", async () => {
    await expect(assertChartEditable({ role: "staff" })).rejects.toThrow("Only the Owner");
    await expect(assertChartEditable({ role: "owner" })).resolves.toBeUndefined();
    await saveSetting("glChartApprovedOn", "2027-01-05");
    await expect(assertChartEditable({ role: "owner" })).resolves.toBeUndefined();
  });

  it("locked after approval; typed unlock lets the Owner change it", async () => {
    await saveSetting("booksChartLock", "afterApproval");
    await expect(assertChartEditable({ role: "owner" })).rejects.toThrow("locked");
    await expect(assertChartEditable({ role: "owner", unlockTyped: " Unlock " })).resolves.toBeUndefined();
    await expect(assertChartEditable({ role: "staff", unlockTyped: "unlock" })).rejects.toThrow("Only the Owner");
    await saveSetting("glChartApprovedOn", "");
    await expect(assertChartEditable({ role: "owner" })).resolves.toBeUndefined();
  });

  it("locked with no unlock here", async () => {
    await saveSetting("booksChartLock", "noUnlock");
    await saveSetting("glChartApprovedOn", "2027-01-05");
    await expect(assertChartEditable({ role: "owner", unlockTyped: "unlock" })).rejects.toThrow("Withdraw the approval");
  });

  it("both forms check it", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/admin/(app)/bookkeeping/gl-actions.ts", "utf8")).toContain("assertChartEditable");
    expect(readFileSync("src/app/admin/(app)/bookkeeping/actions.ts", "utf8")).toContain("assertChartEditable");
  });
});
