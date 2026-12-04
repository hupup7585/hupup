import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * O26 (Phase 1; Complete Rental System p15 "every change is audited"): a scan of every Admin server action (the
 * buttons and forms that change something) for a record of the change: an audit log row, the settings history
 * (saveSetting), or a helper known to write one. A heuristic over the action's own text, so a helper that logs inside
 * can show as a finding. Used by tests/o26-audit-sweep.test.ts.
 */
export type ActionFinding = { file: string; action: string; changes: boolean; recorded: boolean };

const CHANGES = /\.(insert|update|delete)\(|db\.execute\(|saveSetting|set[A-Z]\w*\(|record\w*\(|send\w*\(|revoke|remove\w*\(|create\w*\(|cancel\w*\(|refund\w*\(|charge\w*\(/;
const RECORDS = /auditLog|audit\(|\baudit[A-Z]\w*\(|saveSetting|logAudit|writeAudit|settingHistory|signOutEverywhere|recordConsent|clearEmailAddress|rerunJob|history|\bbookAudit\(|\b(addRecord|decideRecord|recordCashCount|setEquipmentDetails|createOpeningEntry|setChargebackStatus|createJournal|createDoc|setManualStatus|setUnitValues|addBillCredit|addTaxId|retireTaxId|removeOldFile|saveDocFields|saveMeter|recordUsage|markReviewed|addContract|endContract|saveTemplate|retireTemplate|recordSyncSent|clock|fixShift)\(/; // Books helpers that write the Activity log themselves (bookAudit; proved in their tests)
// Other section (O26, Dec 3, 2026): helpers that write the audit log themselves, proved in tests/o26-other-helpers.test.ts
// New plan WF-8 (Dec 3, 2026): the Deliveries stop steps and the staff key helpers write the audit log themselves,
// proved in tests/api-v1-staff.test.ts
const OTHER_RECORDS = /\blogApp\(|\bcloseFreeText\(|\btaskAudit\(|\bsetOwnPassword\(|\bsendLoginCode\(|\bsendLoginEmailCode\(|\brecordOldSolaSale\(|\bsetStopStage\(|\bmarkStopDone\(|\bcreateStaffKey\(|\brevokeStaffKey\(|\bsetHidden\(|\bsetShortLinkOff\(|\baddShortLink\(|\bsetExcluded\(|\bsetPaused\(|\bretryHeldEmail\(|\bsendBulkOrderText\(|\bsendBlast\(|\bmoreAction\b|\bcreateCampaign\(|\bcancelCampaign\(|\bsendCampaign\(|\bsendKeepOffersAsks\(|\brecordComplianceReview\(/; // also A516/A539/other-section helpers that write the Activity log themselves
/** Not a change to anything shared (a cookie on this one device, a read-only search): nothing to record. */
// Payments 26 (Dec 3, 2026): moreAction's helpers (policies, deposits, gift cards, points, charges, PO number) each write
// the audit log themselves, and a split or gift card payment goes through recordPaymentAction; proved in
// tests/payments-26-more-tools.test.ts ("every change leaves an audit record")
export const NOT_A_CHANGE = new Set(["account/actions.ts setSignInWayAction", "pos/actions.ts directorySuggestAction"]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

/** Split a "use server" file into its exported async functions (text up to the next export). */
export function auditSweep(root = "src/app/admin"): ActionFinding[] {
  const out: ActionFinding[] = [];
  for (const f of files(root)) {
    const src = readFileSync(f, "utf8");
    if (!/^\s*["']use server["']/m.test(src.slice(0, 200))) continue;
    const parts = src.split(/\n(?=export async function )/);
    for (const p of parts.slice(1)) {
      const name = p.match(/^export async function (\w+)/)?.[1];
      if (!name) continue;
      out.push({ file: f, action: name, changes: CHANGES.test(p), recorded: RECORDS.test(p) || OTHER_RECORDS.test(p) || NOT_A_CHANGE.has(`${f.replace(/\\/g, "/").replace(/^.*\/admin\/(\(app\)\/)?/, "")} ${name}`) });
    }
  }
  return out;
}

if (process.argv[1]?.endsWith("audit-sweep.ts")) {
  const all = auditSweep();
  const gaps = all.filter((x) => x.changes && !x.recorded);
  console.log(`${all.length} actions, ${all.filter((x) => x.changes).length} change something, ${gaps.length} with no record found:`);
  for (const g of gaps) console.log(`${g.file} ${g.action}`);
}
