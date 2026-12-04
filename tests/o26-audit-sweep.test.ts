import { describe, expect, it } from "vitest";
import { auditSweep } from "../scripts/audit-sweep";

/*
 * O26 audit sweep: every Admin action that changes something should leave a record (audit log or settings history).
 * The scan is a heuristic; the gaps it found on Dec 3, 2026 are the baseline. A new action without a record fails
 * here; fixing an old one lowers the count (then lower BASELINE). Full list: npx tsx scripts/audit-sweep.ts
 */
const BASELINE = 21; // Dec 4, 2026: 21 after Main (Deliveries send template records each text; Phone > Screens edits counted through editScreenDraft, proved in phase3-screen-drafts). // Dec 4, 2026: 27 after Admin (the sweep follows helpers in the same file; Admin library helpers proved in admin-audit-records; inbox labels recorded). Dec 3, 2026: 82 after Books, then Other listed taskAudit, the sign-in and password helpers, recordOldSolaSale and two non-changes (o26-other-helpers)

describe("O26 audit sweep", () => {
  const all = auditSweep();
  it("finds the Admin actions", () => {
    expect(all.length).toBeGreaterThan(100);
  });
  it("no new Admin action that changes something without a record", () => {
    const gaps = all.filter((x) => x.changes && !x.recorded);
    expect(gaps.length).toBeLessThanOrEqual(BASELINE);
  });
});
