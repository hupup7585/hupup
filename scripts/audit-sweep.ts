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
const RECORDS = /auditLog|audit\(|\baudit[A-Z]\w*\(|saveSetting|logAudit|writeAudit|settingHistory|signOutEverywhere|recordConsent|clearEmailAddress|rerunJob|history|\bbookAudit\(|\b(addRecord|decideRecord|recordCashCount|setEquipmentDetails|createOpeningEntry|setChargebackStatus|createJournal|createDoc|setManualStatus|setUnitValues|addBillCredit|addTaxId|retireTaxId|removeOldFile|saveDocFields|saveMeter|recordUsage|markReviewed|addContract|endContract|saveTemplate|retireTemplate|recordSyncSent|sendOrderInvoiceText|sendStatementEmail|clock|fixShift)\(/; // Books helpers that write the Activity log themselves (bookAudit; proved in their tests)
// Other section (O26, Dec 3, 2026): helpers that write the audit log themselves, proved in tests/o26-other-helpers.test.ts
// New plan WF-8 (Dec 3, 2026): the Deliveries stop steps and the staff key helpers write the audit log themselves,
// proved in tests/api-v1-staff.test.ts
// Phone (O26, Dec 4, 2026): setFlagChoice writes settings history and its own audit line, proved in tests/o26-phone-helpers.test.ts
const OTHER_RECORDS = /\bsendRunningLate\(|\bsaveDriverMileage\(|\bsetFlagChoice\(|\blogApp\(|\bcloseFreeText\(|\btaskAudit\(|\bsetOwnPassword\(|\bsendLoginCode\(|\bsendLoginEmailCode\(|\brecordOldSolaSale\(|\bsetStopStage\(|\bmarkStopDone\(|\bcreateStaffKey\(|\brevokeStaffKey\(|\bsetHidden\(|\bsetShortLinkOff\(|\baddShortLink\(|\bsetExcluded\(|\bsetPaused\(|\bretryHeldEmail\(|\bsendBulkOrderText\(|\bsendBlast\(|\bmoreAction\b|\bcreateCampaign\(|\bcancelCampaign\(|\bsendCampaign\(|\bsendKeepOffersAsks\(|\brecordComplianceReview\(/; // also A516/A539/other-section helpers that write the Activity log themselves
// Payments (O26 sweep, Dec 4, 2026): helpers that write the audit log themselves, proved in
// tests/o26-payments-helpers.test.ts (refund, invoice email, refund anytime, tax exempt and its certificate form, saved
// card switch and charge, Stripe backup key removal and switch)
const PAYMENTS_RECORDS = /\brefundOrder\(|\bsendOrderInvoice\(|\brefundPayment\(|\bsetTaxExempt\(|\bsendCertificateForm\(|\bsetSavedCardOn\(|\bchargeSavedCard\(|\bremoveBackupKey\(|\bsetBackupOn\(/;
/** Not a change to anything shared (a cookie on this one device, a read-only search): nothing to record. */
// Payments 26 (Dec 3, 2026): moreAction's helpers (policies, deposits, gift cards, points, charges, PO number) each write
// the audit log themselves, and a split or gift card payment goes through recordPaymentAction; proved in
// tests/payments-26-more-tools.test.ts ("every change leaves an audit record")
// Admin deep audit (Dec 4, 2026): Admin library helpers that write the audit log themselves, proved line by line in
// tests/admin-audit-records.test.ts (reset to original, staff access end, two-step reset, device removal, auto-reply
// switch, unit status and care, the page password and its code)
/** Main (Dec 4, 2026): Phone > Screens edits go through editScreenDraft, which writes an Activity log row ("<action>_draft")
 *  in the same transaction as the draft; proved in tests/phase3-screen-drafts.test.ts. */
const MAIN_RECORDS = /\beditScreenDraft\(/;
const ADMIN_RECORDS = /\b(resetToOriginal|setAccessEnd|resetTwoStep|removeDevice|setAutoReplyOn|setUnitStatus|recordCare|setPagePassword|checkCode|publishNow|createLabel|removeLabel|setHandPrice|sendApprovalEmail)\(/; // sendApprovalEmail: studio.approval_emailed (src/lib/studio/email-approve.ts)
export const NOT_A_CHANGE = new Set(["account/actions.ts setSignInWayAction", "pos/actions.ts directorySuggestAction"]);
// Admin deep audit (Dec 4, 2026): marking an email read or unread is everyday reading, not a change that needs a record
export const ADMIN_NOT_A_CHANGE = new Set(["inbox/actions.ts setReadAction"]);
/** Payments: refundOfferAction only works out the refund offer shown to staff (reads; nothing is changed or sent). */
export const PAYMENTS_NOT_A_CHANGE = new Set(["orders/[id]/cancel-refund-actions.ts refundOfferAction"]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

/** Each function in a file (exported or not, function or arrow): its text up to the next one. */
function bodies(src: string): Map<string, string> {
  const at: [string, number][] = [];
  const re = /(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(|(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>/g;
  for (let m; (m = re.exec(src)); ) at.push([m[1] ?? m[2], m.index]);
  return new Map(at.map(([n, st], i) => [n, src.slice(st, i + 1 < at.length ? at[i + 1][1] : src.length)]));
}

/** Admin deep audit (Dec 4, 2026): an action also counts as recorded when a helper in the same file that it calls
 *  (followed call by call) writes the record, e.g. the staff page's log() helper. */
function recordsVia(text: string, b: Map<string, string>, seen: Set<string>): boolean {
  if (RECORDS.test(text) || OTHER_RECORDS.test(text) || ADMIN_RECORDS.test(text) || MAIN_RECORDS.test(text)) return true;
  if (RECORDS.test(text) || OTHER_RECORDS.test(text) || ADMIN_RECORDS.test(text) || PAYMENTS_RECORDS.test(text)) return true;
  for (const [, c] of text.matchAll(/\b(\w+)\s*\(/g)) {
    if (seen.has(c) || !b.has(c)) continue;
    seen.add(c);
    if (recordsVia(b.get(c)!, b, seen)) return true;
  }
  return false;
}

/** Split a "use server" file into its exported async functions (text up to the next export). */
export function auditSweep(root = "src/app/admin"): ActionFinding[] {
  const out: ActionFinding[] = [];
  for (const f of files(root)) {
    const src = readFileSync(f, "utf8");
    if (!/^\s*["']use server["']/m.test(src.slice(0, 200))) continue;
    const b = bodies(src);
    const parts = src.split(/\n(?=export async function )/);
    for (const p of parts.slice(1)) {
      const name = p.match(/^export async function (\w+)/)?.[1];
      if (!name) continue;
      out.push({ file: f, action: name, changes: CHANGES.test(p), recorded: recordsVia(p, b, new Set([name])) || [NOT_A_CHANGE, ADMIN_NOT_A_CHANGE, PAYMENTS_NOT_A_CHANGE].some((set) => set.has(`${f.replace(/\\/g, "/").replace(/^.*\/admin\/(\(app\)\/)?/, "")} ${name}`)) });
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
