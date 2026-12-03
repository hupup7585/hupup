import { describe, expect, it } from "vitest";
import { auditSweep } from "../scripts/audit-sweep";

/*
 * O26 audit sweep: every Admin action that changes something should leave a record (audit log or settings history).
 * The scan is a heuristic; the gaps it found on Dec 3, 2026 are the baseline. A new action without a record fails
 * here; fixing an old one lowers the count (then lower BASELINE). Full list: npx tsx scripts/audit-sweep.ts
 */
const BASELINE = 82; // 82 after Main merged Admin 2221f72a (109) and Books f460635d (86) on Dec 3, 2026: both sets of records counted; 86 after Books (Dec 3, 2026): bookAudit( counts as a record, the Books helpers that record themselves are listed (tests/books-audit-sweep-helpers.test.ts), and the Order Totals Check action now records; before: 108 after merging Admin 1c0ab10f (option rules: removeRuleAction, setRolesAction) and Website 04789273; Admin asked to add records; 112 after Books 544f9110 (5) and Admin cb6bee0c contacts (2), both asked to add records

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
