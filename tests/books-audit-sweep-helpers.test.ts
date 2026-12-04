import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Books audit (Dec 3, 2026), O26 audit sweep: the Books helpers the sweep accepts as "writes its own record" really do
   write the Activity log (bookAudit) in their own body. If one ever stops, this fails and the sweep must drop it. */
const HELPERS: [string, string][] = [
  ["src/lib/books-accounting-sync.ts", "recordSyncSent"],
  ["src/lib/books-staff-pay.ts", "clock"],
  ["src/lib/books-staff-pay.ts", "fixShift"],
  ["src/lib/books-records.ts", "addRecord"],
  ["src/lib/books-records.ts", "decideRecord"],
  ["src/lib/books-cash-count.ts", "recordCashCount"],
  ["src/lib/books-equipment.ts", "setEquipmentDetails"],
  ["src/lib/gl.ts", "createJournal"],
  ["src/lib/books-chargebacks.ts", "setChargebackStatus"],
  ["src/lib/invoices.ts", "createDoc"],
  ["src/lib/invoices.ts", "setManualStatus"],
  // Books plan Q10, Q13, Q14, Q15 and the new-plan items approved Dec 3, 2026, 2:52 PM ET
  ["src/lib/books-unit-values.ts", "setUnitValues"],
  ["src/lib/books-bill-credits.ts", "addBillCredit"],
  ["src/lib/books-tax-ids.ts", "addTaxId"],
  ["src/lib/books-tax-ids.ts", "retireTaxId"],
  ["src/lib/books-retention.ts", "removeOldFile"],
  ["src/lib/books-documents.ts", "saveDocFields"],
  ["src/lib/books-service-costs.ts", "saveMeter"],
  ["src/lib/books-service-costs.ts", "recordUsage"],
  ["src/lib/books-service-costs.ts", "markReviewed"],
  ["src/lib/books-vendors.ts", "addContract"],
  ["src/lib/books-vendors.ts", "endContract"],
  ["src/lib/books-vendors.ts", "saveTemplate"],
  ["src/lib/books-vendors.ts", "retireTemplate"],
  ["src/lib/invoice-send.ts", "sendOrderInvoiceText"], // Books, invoice by text (Dec 4, 2026)
  ["src/lib/invoices.ts", "sendStatementEmail"], // Books B-27, statement email (Dec 4, 2026)
];

function body(file: string, fn: string): string {
  const src = readFileSync(file, "utf8");
  const start = src.indexOf(`export async function ${fn}(`);
  expect(start, `${fn} in ${file}`).toBeGreaterThanOrEqual(0);
  const end = src.indexOf("\n}\n", start);
  return src.slice(start, end);
}

describe("Books helpers the audit sweep trusts", () => {
  it.each(HELPERS)("%s %s writes the Activity log", (file, fn) => {
    expect(body(file, fn)).toMatch(/bookAudit\(|auditLog/);
  });
  it("createOpeningEntry goes through createJournal", () => {
    expect(body("src/lib/books-setup.ts", "createOpeningEntry")).toMatch(/createJournal\(/);
  });
  it("the sweep lists exactly these names", () => {
    const sweep = readFileSync("scripts/audit-sweep.ts", "utf8");
    const listed = /\\b\(([^)]*)\)\\\(/.exec(sweep)?.[1].split("|") ?? [];
    expect(listed.sort()).toEqual([...HELPERS.map(([, f]) => f), "createOpeningEntry"].sort());
  });
});
