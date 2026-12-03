import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

/* Phase plan item 15 (Payments, approved Dec 3, 2026): the acceptance test set. Each of the 15 plain-English acceptance
   tests in the Payments phase plan names the test file(s) that prove it; this file fails if one goes missing or loses
   what it checks. The receipt (acceptance 9) is checked here directly: the paid invoice is the printable receipt. */
const ACCEPTANCE: { n: number; what: string; files: [string, string][] }[] = [
  { n: 1, what: "Preview site never moves money (switch Off)", files: [["wf-preview-never-moves-money.test.ts", "previewNoMoney"]] },
  { n: 2, what: "Refund needs a reason (switch Off)", files: [["wf-refund-needs-reason.test.ts", "refundReasonRequired"]] },
  { n: 3, what: "Payment exceptions list, each once; a clean order shows nothing", files: [["wf-payment-exceptions.test.ts", "listPaymentExceptions"]] },
  { n: 4, what: "Above the Owner's amount only the Owner refunds", files: [["wf-refund-owner-above.test.ts", "refundOwnerAboveDollars"]] },
  { n: 5, what: "Bank transfer, reference and awaiting review", files: [["wf-offline-payments.test.ts", "offlineAwaitingReview"]] },
  { n: 6, what: "Dashboard numbers equal the database", files: [["wf-payment-exceptions.test.ts", "paymentDashboardNumbers"]] },
  { n: 7, what: "Reconciliation: Sola sale with no payment, payment not in Sola", files: [["wf-payment-exceptions.test.ts", "orphanCharge"], ["books-long-6-order-totals-check.test.ts", "books"]] },
  { n: 8, what: "CSV totals equal the rows", files: [["wf-payment-downloads.test.ts", "Total booked"]] },
  { n: 9, what: "Receipt: order, amounts, balance, never a card number", files: [["d7-invoice-paid-lines.test.ts", "Paid: $232.47"]] },
  { n: 10, what: "Payment reminders: Off sends nothing, never a charge", files: [["wf-payment-reminders.test.ts", "paymentReminders"]] },
  { n: 11, what: "Deposit policy and payment plan due amounts and dates", files: [["item46-deposit.test.ts", "depositBalanceDaysBefore"], ["payment-plan.test.ts", "paymentPlanOn"]] },
  { n: 12, what: "A Delivery login gets no money field on any page or download", files: [["wf-driver-no-money.test.ts", "REPORT_SECTION"], ["wf-drivers-no-money.test.ts", "delivery"]] },
  { n: 13, what: "Test and live keys never mixed", files: [["wf-payment-keys-check.test.ts", "paymentKeyWarnings"]] },
  { n: 14, what: "Payment API documentation matches the code", files: [["wf-payments-api-doc.test.ts", "payments-api.md"]] },
  { n: 15, what: "Signature, duplicates, failure, refund permission, reconciliation", files: [["sola-webhook-log.test.ts", "signature"], ["item9-webhooks-idempotent.test.ts", "once"], ["staff-can-refund-switch.test.ts", "liveRefundAllowed"], ["books-long-6-order-totals-check.test.ts", "books"]] },
];

describe("Payments phase plan: acceptance test set", () => {
  for (const a of ACCEPTANCE) {
    it(`acceptance ${a.n}: ${a.what}`, () => {
      for (const [file, phrase] of a.files) {
        const p = `tests/${file}`;
        expect(existsSync(p), p).toBe(true);
        expect(readFileSync(p, "utf8"), `${p} checks ${phrase}`).toContain(phrase);
      }
    });
  }

  it("acceptance 9: the paid invoice (the printable receipt) shows the order's payments and balance and never card data", () => {
    const doc = readFileSync("src/components/InvoiceDocument.tsx", "utf8");
    expect(doc).toContain("invoicePaidLines(d)");
    expect(doc).toContain("data-invoice");
    for (const bad of [/last4/i, /cardNumber/i, /maskedCard/i, /xMaskedCardNumber/i, /xCardNum/i, /\bcvv\b/i, /\bexp(iry|iration)\b/i]) expect(doc).not.toMatch(bad);
    expect(readFileSync("src/app/invoice/[id]/page.tsx", "utf8")).toContain("<PrintButton />");
  });
});
