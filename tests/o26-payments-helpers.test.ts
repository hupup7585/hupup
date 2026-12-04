import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { auditSweep, PAYMENTS_NOT_A_CHANGE } from "../scripts/audit-sweep";

/*
 * O26 audit sweep, Payments (Dec 4, 2026): the helpers the sweep counts as recording really write the Activity log
 * themselves (no card numbers or keys in it), the payment link button now writes its own record, and refundOfferAction
 * only reads (it works out the refund offer shown to staff).
 */
const fnBody = (file: string, name: string) => {
  const src = readFileSync(file, "utf8");
  const m = src.match(new RegExp(`export (async )?function ${name}\\b`));
  expect(m, `${name} in ${file}`).toBeTruthy();
  const i = m!.index!;
  const j = src.indexOf("\nexport ", i + 10);
  return src.slice(i, j === -1 ? undefined : j);
};

const HELPERS: [string, string, RegExp][] = [
  ["src/lib/refunds.ts", "refundOrder", /insert\(schema\.auditLog\)/],
  ["src/lib/invoice-send.ts", "sendOrderInvoice", /insert\(schema\.auditLog\)/],
  ["src/lib/refund-anytime.ts", "refundPayment", /insert\(schema\.auditLog\)/],
  ["src/lib/tax-exempt.ts", "setTaxExempt", /\baudit\(/],
  ["src/lib/tax-exempt.ts", "sendCertificateForm", /\baudit\(/],
  ["src/lib/saved-card.ts", "setSavedCardOn", /insert\(schema\.auditLog\)/],
  ["src/lib/saved-card.ts", "chargeSavedCard", /insert\(schema\.auditLog\)/],
  // the Stripe backup changes all go through saveBackup, which writes the log (the field name and last 4 only)
  ["src/lib/stripe-backup.ts", "removeBackupKey", /\bsaveBackup\(/],
  ["src/lib/stripe-backup.ts", "setBackupOn", /\bsaveBackup\(/],
];

describe("O26 audit sweep: Payments", () => {
  it("each helper the sweep counts writes the Activity log itself", () => {
    for (const [file, name, re] of HELPERS) expect(fnBody(file, name), `${name}`).toMatch(re);
    const sb = readFileSync("src/lib/stripe-backup.ts", "utf8");
    const save = sb.slice(sb.indexOf("async function saveBackup"), sb.indexOf("async function saveBackup") + 700);
    expect(save).toContain("insert(schema.auditLog)");
    expect(save).toContain("never a key's value in the log");
  });

  it("the payment link button records who sent it, for which order and how (no link or message text)", () => {
    const b = fnBody("src/app/admin/(app)/orders/actions.ts", "sendPayLinkAction");
    expect(b).toContain('action: "order.pay_link_sent"');
    expect(b).toMatch(/after: \{ texted: Boolean\(r\.texted\), emailed: Boolean\(r\.emailed\), dueCents: dueAll \}/);
  });

  it("refundOfferAction only reads: its helper changes nothing", () => {
    expect(PAYMENTS_NOT_A_CHANGE.has("orders/[id]/cancel-refund-actions.ts refundOfferAction")).toBe(true);
    expect(fnBody("src/lib/cancel-refund.ts", "refundOffer")).not.toMatch(/\.(insert|update|delete)\(|execute\(|send\w*\(/);
  });

  it("none of the ten Payments actions Main listed is a gap any more", () => {
    const gaps = auditSweep().filter((x) => x.changes && !x.recorded).map((x) => `${x.file.replace(/\\/g, "/")} ${x.action}`);
    for (const a of ["refundOfferAction", "sendOrderInvoiceAction", "refundPaymentAction", "sendPayLinkAction", "setTaxExemptAction", "sendCertificateFormAction", "savedCardSwitchAction", "chargeSavedCardAction", "refundAction"])
      expect(gaps.filter((g) => g.endsWith(` ${a}`)), a).toEqual([]);
    expect(gaps.filter((g) => g.includes("stripe-backup/"))).toEqual([]);
  });
});
