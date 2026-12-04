"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { BOOKS_OPTIONS, BOOKS_OPTION_KEYS } from "@/lib/books-options";

export type BooksOptionsResult = { ok: boolean; message: string };
const KEYS = [...BOOKS_OPTION_KEYS, "booksOptionsAccountantOk"] as const;
/**
 * Every Books option is edited on this page (Bookkeeping, Settings, Books Options). Listed by name so a new option
 * cannot be left without its Admin field: the type makes each key appear here once.
 */
const EDITED_ON_BOOKS_OPTIONS = {
  booksMoneyExceptions: true,
  booksMoneyDashboard: true,
  booksBookkeeperRole: true,
  booksDocCategories: true,
  booksUnitValues: true,
  booksBusinessReports: true,
  booksRptCustomers: true,
  booksRptTowns: true,
  booksRptStaff: true,
  booksRptItems: true,
  booksRptExpected: true,
  booksRptOverpaid: true,
  booksRptOverdue: true,
  booksRptFeesTips: true,
  booksRptYearCompare: true,
  booksRptJobCost: true,
  booksRptKpi: true,
  booksRptTelecom: true,
  booksRptRouteCost: true,
  booksRestoreTest: true,
  booksRestoreTestedOn: true,
  booksBackupPlan: true,
  booksCloseChecklist: true,
  booksConfirmAgain: true,
  booksEntryStatus: true,
  booksLegalName: true,
  booksDba: true,
  booksBusinessAddress: true,
  booksSetupHelper: true,
  booksProtectAccounts: true,
  booksBankFileDetails: true,
  booksBankLineTools: true,
  booksDuplicateBills: true,
  booksBillApprovalOver: true,
  booksRecords: true,
  booksTaxChecklist: true,
  booksPlanning: true,
  booksBudget: true,
  booksCashCushion: true,
  booksDisasterExport: true,
  booksCashCount: true,
  booksSupplies: true,
  booksTaxFilingDetails: true,
  booksUseTaxCategories: true,
  booksUseTaxRate: true,
  booksHealthCheck: true,
  booksRetentionYears: true,
  booksCustomerGroups: true,
  booksQuoteExpiry: true,
  booksInvoiceTracking: true,
  booksExemptReview: true,
  booksStatementStyles: true,
  booksChargebackCases: true,
  booksAccountPanel: true,
  booksBillLines: true,
  booksReview1099: true,
  booksWorkerRecords: true,
  booksImportUndo: true,
  booksEquipmentDetails: true,
  booksPayback: true,
  booksSeasonReport: true,
  booksVehicleCategories: true,
  booksMonthEndPackage: true,
  booksAlertsOver: true,
  booksGoals: true,
  booksMilestones: true,
  booksReceiptText: true,
  booksReportEmails: true,
  booksProfitBy: true,
  booksChargebackEvidence: true,
  booksEquipmentConditions: true,
  booksChargebackRemindDays: true,
  booksExemptRemindDays: true,
  booksRenewRemindDays: true,
  booksAlertsDays: true,
  booksYearCloseExtra: true,
  booksFreeToSpendDays: true,
  booksDuplicateDays: true,
  booksDuplicatePayDays: true,
  booksUnusualExpense: true,
  booksSettingsWho: true,
  booksDailyReconInvoices: true,
  booksQbDiscountLines: true,
  booksAlertsEmail: true,
  booksUnitValuesWho: true,
  booksSupplierCredits: true,
  booksTelecomTwilio: true,
  booksTaxIds: true,
  booksRetentionRemove: true,
  booksRptPay: true,
  booksAccountingSync: true,
  booksBankFeed: true,
  booksLocations: true,
  booksDocPriceQty: true,
  booksDocDescriptions: true,
  booksDocEventInfo: true,
  booksDocSender: true,
  booksDocCustomFields: true,
  booksDocLanguage: true,
  booksDocWordsApproved: true,
  booksDepositLateDays: true,
  booksGiftSoldFrom: true, booksPnlPercent: true, booksReceiptCamera: true, booksItemCostCategories: true, booksByItemOrder: true, booksRptVendors: true, booksYearEndPdf: true, booksCashByStaff: true,
  booksUsageAlerts: true,
  booksUsageAlertLevels: true,
  booksCostPackets: true,
  booksGiftCards: true,
  booksTipSplit: true,
  booksVendorContracts: true,
  booksVendorEmails: true,
  booksPdfAttach: true,
  booksRptInventory: true,
  booksDocItemPhotos: true,
  booksTimeClock: true,
  booksStaffItemCost: true,
  booksCommissions: true,
  booksContractorSplit: true,
  booksIncomeByCategory: true,
  booksPoExport: true,
  booksTaxOverrideFlag: true,
  booksOrderListDue: true,
  booksRptFulfillment: true,
  booksContractRemindDays: true,
  booksCostScenarios: true,
  booksTimeClockSelf: true,
  booksExpectedWindow: true,
  booksQuoteValidDays: true,
  booksDocNamedTerms: true,
  booksDepositRecognition: true,
  booksMoneyGuard: true,
  booksMatchSuggestions: true,
  booksReconciliation: true,
  booksBankFileTypes: true,
  booksPaidServices: true,
  booksRefundApproval: true,
  booksCancelFeeTax: true,
  booksEstimatedTax: true,
  booksMoveDueDates: true,
  booksGovHolidays: true,
  booksCountyTownsAll: true,
  salesTaxByCounty: true,
  salesTaxCountyRates: true,
  booksFilesBackup: true,
  booksReuseExemptCert: true,
  booksSolaFees: true,
  booksSolaMatchTolerance: true,
  booksSolaBatchDays: true,
  booksQuickbooksAccounts: true,
  booksCorrectionDate: true,
  booksTaxBasis: true,
  taxRoundPerBooking: true,
  booksInvoicePrefixes: true,
  booksInvoiceYear: true,
  booksLateFee: true,
  booksBankBalance: true,
  booksOverpaidExtra: true,
  booksTrackDeposits: true,
  booksReceiptOver: true,
  booksPhoneCardWord: true,
  booksPhoneCardCustom: true,
  booksTaxPeriodEdit: true,
  booksEntryKinds: true,
  booksExtraKinds: true,
  booksInterestOwnerMoney: true,
  booksNotSalesCategories: true,
  booksChartLock: true,
  booksOverpaymentName: true,
  booksOverpaymentCustom: true,
  booksMissingOrders: true,
  booksDepositCategory: true,
  booksSimpleMode: true,
  booksInvoiceStreet: true,
  booksInvoiceTermsLine: true,
  booksInvoiceFooter: true,
} satisfies Record<(typeof BOOKS_OPTION_KEYS)[number], true>;
void EDITED_ON_BOOKS_OPTIONS; // a "use server" file exports only actions

/** Books deep check (Dec 3, 2026): the Books options. Owner only, checked, logged; undo below. */
export async function saveBooksOptionsAction(values: Record<string, string>, accountantOk: string[]): Promise<BooksOptionsResult> {
  const me = await requireOwner("/admin/bookkeeping");
  const next: Record<string, string> = {};
  for (const o of BOOKS_OPTIONS) {
    const v = o.text ? String(values?.[o.key] ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join("\n") : String(values?.[o.key] ?? "").trim();
    if (o.text) {
      const problem = o.text.check(v);
      if (problem) return { ok: false, message: `${o.label}: ${problem}` };
      // Books audit (Dec 3, 2026): no Books Options text may hold a full card number (only some checks looked for one)
      try {
        (await import("@/lib/books")).assertNoCardNumber(v);
      } catch (e) {
        return { ok: false, message: `${o.label}: ${(e as Error).message}` };
      }
    } else if (!o.choices?.some((c) => c.value === v)) return { ok: false, message: `${o.label}: choose one of the choices.` };
    if (v && o.accountant && !accountantOk?.includes(o.key)) return { ok: false, message: `${o.label}: tick that the accountant said OK first.` };
    next[o.key] = v;
  }
  // the original town list, unchanged, is saved as empty (today's built-in list)
  {
    const { COUNTY_TOWNS } = await import("@/lib/books");
    const { formatCountyTowns, parseFullCountyTowns } = await import("@/lib/books-settings");
    const mine = parseFullCountyTowns(next.booksCountyTownsAll);
    if (!mine || formatCountyTowns(mine) === formatCountyTowns(COUNTY_TOWNS)) next.booksCountyTownsAll = "";
    else next.booksCountyTownsAll = formatCountyTowns(mine);
  }
  next.booksOptionsAccountantOk = BOOKS_OPTIONS.filter((o) => o.accountant && next[o.key] && accountantOk?.includes(o.key)).map((o) => o.key).join(",");
  const before = (await getSettings()) as unknown as Record<string, unknown>;
  const changed: Record<string, [string, string]> = {};
  for (const k of KEYS) {
    if (String(before[k] ?? "") === next[k]) continue;
    await saveSetting(k as never, next[k] as never, me.userId ?? null, "Bookkeeping: Books Options");
    changed[k] = [String(before[k] ?? ""), next[k]];
  }
  if (Object.keys(changed).length) await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "settings.books_options_saved", entityType: "settings", entityId: "bookkeeping", after: changed });
  revalidatePath("/admin/bookkeeping");
  return { ok: true, message: Object.keys(changed).length ? "Saved the Books options." : "No changes." };
}

export async function undoBooksOptionsAction(): Promise<BooksOptionsResult> {
  const me = await requireOwner("/admin/bookkeeping");
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange(KEYS as never, me.userId ?? null, "Bookkeeping: Books Options");
  revalidatePath("/admin/bookkeeping");
  if (!r.restored.length) return { ok: false, message: "Nothing has been changed here yet." };
  return { ok: true, message: "The last change was undone." };
}
