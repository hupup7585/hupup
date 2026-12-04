import { describe, expect, it } from "vitest";
import { auditSweep } from "../scripts/audit-sweep";

/*
 * O26 audit sweep: every Admin action that changes something should leave a record (audit log or settings history).
 * The scan is a heuristic; the gaps it found on Dec 3, 2026 are the baseline. A new action without a record fails
 * here; fixing an old one lowers the count (then lower BASELINE). Full list: npx tsx scripts/audit-sweep.ts
 */
const BASELINE = 15; // Dec 4, 2026: 68 this morning; 15 after Admin (AUDIT-8), Main (Deliveries text record, Screens edits via editScreenDraft) and Other (campaign and compliance helpers). The 15 left are Payments' (10) and Phone Line's (5), closed in their branches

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
