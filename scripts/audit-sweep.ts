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
const OTHER_RECORDS = /\blogApp\(|\bcloseFreeText\(|\btaskAudit\(|\bsetOwnPassword\(|\bsendLoginCode\(|\bsendLoginEmailCode\(|\brecordOldSolaSale\(|\bsetStopStage\(|\bmarkStopDone\(|\bcreateStaffKey\(|\brevokeStaffKey\(|\bmoreAction\b/;
// Payments (O26 sweep, Dec 4, 2026): helpers that write the audit log themselves, proved in
// tests/o26-payments-helpers.test.ts (invoice email, refund, tax exempt and its certificate form, saved card switch and
// charge, Stripe backup key removal and switch)
const PAYMENTS_RECORDS = /\brefundOrder\(|\bsendOrderInvoice\(|\brefundPayment\(|\bsetTaxExempt\(|\bsendCertificateForm\(|\bsetSavedCardOn\(|\bchargeSavedCard\(|\bremoveBackupKey\(|\bsetBackupOn\(/;
/** Not a change to anything shared (a cookie on this one device, a read-only search): nothing to record. */
// Payments 26 (Dec 3, 2026): moreAction's helpers (policies, deposits, gift cards, points, charges, PO number) each write
// the audit log themselves, and a split or gift card payment goes through recordPaymentAction; proved in
// tests/payments-26-more-tools.test.ts ("every change leaves an audit record")
export const NOT_A_CHANGE = new Set(["account/actions.ts setSignInWayAction", "pos/actions.ts directorySuggestAction"]);
/** Payments: refundOfferAction only works out the refund offer shown to staff (reads; nothing is changed or sent). */
export const PAYMENTS_NOT_A_CHANGE = new Set(["orders/[id]/cancel-refund-actions.ts refundOfferAction"]);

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
      out.push({ file: f, action: name, changes: CHANGES.test(p), recorded: RECORDS.test(p) || OTHER_RECORDS.test(p) || PAYMENTS_RECORDS.test(p) || [NOT_A_CHANGE, PAYMENTS_NOT_A_CHANGE].some((set) => set.has(`${f.replace(/\\/g, "/").replace(/^.*\/admin\/(\(app\)\/)?/, "")} ${name}`)) });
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
