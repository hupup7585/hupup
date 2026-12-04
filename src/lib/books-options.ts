import { parseBudget } from "@/lib/books-budget-parse";
import { parseGroups } from "@/lib/books-customer-groups";
import { parseGoals } from "@/lib/books-goals-parse";
import { parseReportEmails } from "@/lib/books-report-emails-parse";
import { parseDays, parseLabelList, parseUnusualExpense } from "@/lib/books-list-parse";

/**
 * Books deep check (Abraham, Dec 2, 2026, 8:40 PM ET): every open Books choice is built and waits behind one of these
 * options (Bookkeeping, Settings, Books Options). The first choice of each is today's behavior and is what an empty
 * setting means. A choice that changes how tax is counted or reported works only once the Owner ticks that the
 * accountant said OK for it; until then today's behavior stays.
 */
export const BOOKS_OPTION_KEYS = ["booksCancelFeeTax", "booksEstimatedTax", "booksMoveDueDates", "booksGovHolidays", "booksCountyTownsAll", "salesTaxByCounty", "salesTaxCountyRates", "booksFilesBackup", "booksReuseExemptCert", "booksSolaFees", "booksSolaMatchTolerance", "booksSolaBatchDays", "booksQuickbooksAccounts", "booksCorrectionDate", "booksTaxBasis", "taxRoundPerBooking", "booksInvoicePrefixes", "booksInvoiceYear", "booksLateFee", "booksBankBalance", "booksOverpaidExtra", "booksTrackDeposits", "booksReceiptOver", "booksPhoneCardWord", "booksPhoneCardCustom", "booksTaxPeriodEdit", "booksEntryKinds", "booksExtraKinds", "booksInterestOwnerMoney", "booksNotSalesCategories", "booksChartLock", "booksOverpaymentName", "booksOverpaymentCustom", "booksMissingOrders", "booksDepositCategory", "booksSimpleMode", "booksInvoiceStreet", "booksInvoiceTermsLine", "booksInvoiceFooter", "booksRefundApproval", "booksPaidServices", "booksBankFileTypes", "booksReconciliation", "booksMatchSuggestions", "booksMoneyGuard", "booksDepositRecognition", "booksMoneyExceptions", "booksMoneyDashboard", "booksBookkeeperRole", "booksDocCategories", "booksUnitValues", "booksBusinessReports", "booksRptCustomers", "booksRptTowns", "booksRptStaff", "booksRptItems", "booksRptExpected", "booksRptOverpaid", "booksRptOverdue", "booksRptFeesTips", "booksRptYearCompare", "booksRptJobCost", "booksRptKpi", "booksRptTelecom", "booksRptRouteCost", "booksRestoreTest", "booksRestoreTestedOn", "booksBackupPlan", "booksCloseChecklist", "booksConfirmAgain", "booksEntryStatus", "booksLegalName", "booksDba", "booksBusinessAddress", "booksSetupHelper", "booksProtectAccounts", "booksBankFileDetails", "booksBankLineTools", "booksDuplicateBills", "booksBillApprovalOver", "booksRecords", "booksTaxChecklist", "booksPlanning", "booksBudget", "booksCashCushion", "booksDisasterExport", "booksCashCount", "booksSupplies", "booksTaxFilingDetails", "booksUseTaxCategories", "booksUseTaxRate", "booksHealthCheck", "booksRetentionYears", "booksCustomerGroups", "booksQuoteExpiry", "booksInvoiceTracking", "booksExemptReview", "booksStatementStyles", "booksChargebackCases", "booksAccountPanel", "booksBillLines", "booksReview1099", "booksWorkerRecords", "booksImportUndo", "booksEquipmentDetails", "booksPayback", "booksSeasonReport", "booksVehicleCategories", "booksMonthEndPackage", "booksAlertsOver", "booksGoals", "booksMilestones", "booksReceiptText", "booksReportEmails", "booksProfitBy", "booksChargebackEvidence", "booksEquipmentConditions", "booksChargebackRemindDays", "booksExemptRemindDays", "booksRenewRemindDays", "booksAlertsDays", "booksYearCloseExtra", "booksFreeToSpendDays", "booksDuplicateDays", "booksDuplicatePayDays", "booksUnusualExpense", "booksSettingsWho", "booksDailyReconInvoices", "booksQbDiscountLines", "booksAlertsEmail", "booksUnitValuesWho", "booksSupplierCredits", "booksTelecomTwilio", "booksTaxIds", "booksRetentionRemove", "booksRptPay", "booksAccountingSync", "booksBankFeed", "booksLocations", "booksDocPriceQty", "booksDocDescriptions", "booksDocEventInfo", "booksDocSender", "booksDocCustomFields", "booksDocLanguage", "booksDocWordsApproved", "booksUsageAlerts", "booksUsageAlertLevels", "booksCostPackets", "booksGiftCards", "booksTipSplit", "booksVendorContracts", "booksVendorEmails", "booksPdfAttach", "booksRptInventory", "booksDocItemPhotos", "booksTimeClock", "booksStaffItemCost", "booksCommissions", "booksContractorSplit", "booksIncomeByCategory", "booksPoExport", "booksTaxOverrideFlag", "booksOrderListDue", "booksRptFulfillment", "booksContractRemindDays", "booksCostScenarios", "booksTimeClockSelf", "booksExpectedWindow", "booksQuoteValidDays", "booksDocNamedTerms", "booksDepositLateDays", "booksGiftSoldFrom", "booksPnlPercent", "booksReceiptCamera", "booksItemCostCategories", "booksByItemOrder", "booksRptVendors", "booksYearEndPdf", "booksCashByStaff"] as const;
export type BooksOptionKey = (typeof BOOKS_OPTION_KEYS)[number];

export type BooksOption = {
  key: BooksOptionKey;
  label: string;
  help: string;
  /** a choice list (the first is today's), or a text box (empty is today's) checked by `check` */
  /** The first is the default (today's); `note`: one line on what it does (shown under it). */
  choices?: { value: string; label: string; note?: string }[];
  text?: { rows: number; placeholder: string; check: (v: string) => string | null };
  accountant?: boolean;
  /** shown only when this other option is set to this value */
  showWhen?: [BooksOptionKey, string];
};

const parseDocFieldLines = (v: string) => {
  const rows = v.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (rows.length > 10) return "Up to 10 lines.";
  const bad = rows.find((r) => !/^[^:]{1,40}:\s*.{1,120}$/.test(r));
  return bad ? `Write each line like Permit number: 12345. Not understood: ${bad.slice(0, 40)}` : null;
};
const docApprovedProblem = (v: string) => {
  const bad = v.split(/[\s,]+/).map((x) => x.trim().toLowerCase()).filter(Boolean).filter((x) => !["event", "sender", "terms", "es", "fr", "cancelled", "termsline", "phonecard"].includes(x));
  return bad.length ? `Write only event, sender, terms, es, fr, cancelled, termsline or phonecard, separated by commas. Not known: ${bad.join(", ")}.` : null;
};
const usageLevelsProblem = (v: string) => {
  const parts = v.trim() ? v.trim().split(/[\s,%]+/).filter(Boolean) : [];
  return parts.length > 5 || parts.some((x) => !/^\d+$/.test(x) || Number(x) < 1 || Number(x) > 100) ? "Write up to 5 whole percents from 1 to 100, like 50, 75, 90." : null;
};
const staffRateProblem = (v: string, parts: 2 | 3) => {
  const rows: string[] = v.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (rows.length > 30) return "Up to 30 lines.";
  for (const line of rows) {
    const bits = line.split(":").map((x) => x.trim());
    const pct = Number((bits[bits.length - 1] ?? "").replace("%", ""));
    if (bits.length !== parts || bits.slice(0, -1).some((b) => !b) || !Number.isFinite(pct) || pct < 0 || pct > 100)
      return parts === 2 ? `Write each line like Sarah: 5%. Not understood: ${line.slice(0, 40)}` : `Write each line like Castle: Moshe: 30%. Not understood: ${line.slice(0, 40)}`;
  }
  return null;
};
const categoryAccountsProblem = (v: string) => {
  const rows = v.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (rows.length > 40) return "Up to 40 lines.";
  for (const line of rows) if (!/^[^:]{1,60}:\s*[^:\t]{1,60}$/.test(line)) return `Write each line like Bounce Houses: Bounce House Income. Not understood: ${line.slice(0, 40)}`;
  return null;
};
const costScenariosProblem = (v: string) => {
  if (!v.trim()) return null;
  const n = v.split(",").map((x) => Number(x.trim()));
  return n.length > 5 || n.some((x) => !Number.isInteger(x) || x < 1 || x > 1_000_000) ? "Write up to 5 whole numbers of orders, like 100, 500, 1000." : null;
};
const holidaysProblem = (v: string) => {
  for (const line of v.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^(\d{4}-\d{2}-\d{2})(\s+.{0,60})?$/.exec(line);
    if (!m || Number.isNaN(Date.parse(`${m[1]}T12:00:00Z`)) || new Date(`${m[1]}T12:00:00Z`).toISOString().slice(0, 10) !== m[1]) return `"${line}": write the date as 2027-07-05, then the name.`;
  }
  return v.split(/\r?\n/).filter((l) => l.trim()).length > 60 ? "Up to 60 holidays." : null;
};

const townsProblem = (v: string) => {
  if (!v.trim()) return null;
  const lines = v.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 20) return "Up to 20 counties.";
  for (const line of lines) {
    const m = line.match(/^([A-Za-z][A-Za-z .'-]{1,29})\s*:\s*(.+)$/);
    if (!m) return `"${line.slice(0, 40)}": write the county, a colon, then its towns with commas.`;
    const towns = m[2].split(",").map((t) => t.trim()).filter(Boolean);
    if (!towns.length || towns.length > 200) return `${m[1]}: 1 to 200 towns.`;
    const bad = towns.find((t) => !/^[A-Za-z][A-Za-z .'-]{0,39}$/.test(t));
    if (bad) return `"${bad}": town names in letters only.`;
  }
  return null;
};

export const BOOKS_OPTIONS: BooksOption[] = [
  {
    key: "booksCancelFeeTax",
    label: "Sales Tax on a Kept Cancellation Fee",
    help: "A cancelled booking whose card money is kept as a cancellation fee: the sales tax in that money stays counted as collected (today), or comes out of the tax collected.",
    choices: [
      { value: "", label: "Keep it as collected (today)" },
      { value: "remove", label: "Take it out (ask your accountant first)" },
    ],
    accountant: true,
  },
  {
    key: "booksEstimatedTax",
    label: "Estimated Tax Reminders",
    help: "The reminders on the Overview for estimated income tax. A calendar-year C-Corporation pays on the 15th of April, June, September and December.",
    choices: [
      { value: "", label: "Person: Apr, Jun, Sep, Jan 15 (today)" },
      { value: "ccorp", label: "C-Corporation: Apr, Jun, Sep, Dec 15" },
      { value: "off", label: "Off: no estimated tax reminders" },
    ],
    accountant: true,
  },
  {
    key: "booksMoveDueDates",
    label: "Move Due Dates off Weekends and Holidays",
    help: "A sales tax or estimated tax date on a Saturday, Sunday or a holiday listed below moves to the next business day in the reminders.",
    choices: [
      { value: "", label: "Off: keep the date (today)" },
      { value: "on", label: "On: the next business day" },
    ],
  },
  {
    key: "booksGovHolidays",
    label: "Government Holidays",
    help: "One per line: the date, then the name, like 2027-07-05 Independence Day (observed). Used only when due dates move.",
    text: { rows: 4, placeholder: "2027-07-05 Independence Day (observed)", check: holidaysProblem },
    showWhen: ["booksMoveDueDates", "on"],
  },
  {
    key: "booksCountyTownsAll",
    label: "Towns and Their Counties",
    help: "Every town the sales tax report knows, one county per line. Add, remove or move a town. Empty the box (then Save) to go back to the original list.",
    text: { rows: 6, placeholder: "Orange: kiryas joel, monroe, chester", check: townsProblem },
  },
  {
    key: "salesTaxByCounty",
    label: "Charge Sales Tax by the Delivery County",
    help: "Off: the delivery zone's rate, else the business-wide rate (today). On: an order with no zone rate pays its delivery county's rate from the list below. New prices only; ask your accountant for the rates.",
    choices: [
      { value: "", label: "Off: zone rate, else the business-wide rate (today)" },
      { value: "on", label: "On: the delivery county's rate" },
    ],
    accountant: true,
  },
  {
    key: "salesTaxCountyRates",
    label: "Sales Tax by County",
    help: "One county per line: the county, its percent, and the New York reporting code if you want it, like Rockland: 8.375: 4331.",
    text: { rows: 3, placeholder: "Rockland: 8.375", check: (v) => (parseCountyRatesText(v) ? null : "Write each line like Rockland: 8.375 (a percent up to 20).") },
    showWhen: ["salesTaxByCounty", "on"],
  },
  {
    key: "booksFilesBackup",
    label: "Back up the Books Files",
    help: "Receipts, bills and tax-exempt certificates. Off: they are not in the weekly backup (today); you can still download them any time below. Weekly: the backup email carries a zip of them (8 MB or less attached, else a copy in the file storage and a link).",
    choices: [
      { value: "", label: "Off: download only (today)" },
      { value: "weekly", label: "Weekly: with the backup email" },
    ],
  },
  {
    key: "booksReuseExemptCert",
    label: "Reuse a Customer's Exempt Certificate",
    help: "When a booking is marked tax exempt. Off: each booking needs its own certificate, and the form is sent (today). Same number: the certificate on file from the customer's booking with the same exempt number is attached. Any: the customer's latest certificate on file is attached. Ask your accountant how long a certificate counts.",
    choices: [
      { value: "", label: "Off: a certificate for each booking (today)" },
      { value: "same-number", label: "Same exempt number: reuse it" },
      { value: "customer", label: "Any: the customer's latest certificate" },
    ],
    accountant: true,
  },
  {
    key: "booksSolaFees",
    label: "Sola Fees in the Books",
    help: "Estimate only: the Sola fees tab estimates each fee from your rate; real fees are typed as a Processor fee expense (today). Monthly: the Sola fees tab adds a form for each month's total from the statement, once a month.",
    choices: [
      { value: "", label: "Estimate only (today)" },
      { value: "monthly", label: "Monthly total from the statement" },
    ],
  },
  {
    key: "booksSolaMatchTolerance",
    label: "Sola Deposit Match Tolerance ($)",
    help: "Empty or 0: a Sola deposit matches only when it equals the estimate to the cent (today). For example 1.00: it matches within $1.00, and a deposit less than the estimate offers the difference as a Sola fee you add with one click. Refunds in the batch come off the estimate.",
    text: { rows: 1, placeholder: "0.00", check: (v) => (!v.trim() || (/^\d{1,2}(\.\d{1,2})?$/.test(v.trim()) && Number(v) <= 50) ? null : "Write an amount up to 50.00, like 1.00.") },
  },
  {
    key: "booksSolaBatchDays",
    label: "Days a Sola Batch Can Cover",
    help: "1: a Sola deposit is matched to one day's card payments (today). 2 or 3: also to the payments of 2 or 3 days in a row, with their refunds.",
    choices: [
      { value: "", label: "1 day (today)" },
      { value: "2", label: "Up to 2 days" },
      { value: "3", label: "Up to 3 days" },
    ],
  },
  {
    key: "booksQuickbooksAccounts",
    label: "QuickBooks Account Names",
    help: "Empty: the names the QuickBooks files always used (today). Write only the ones to change, one per line, like Delivery: Delivery Income. The names: Bank account, Rentals, Delivery, Services, Tips, Deposits, Cancellation fees, Refunds, Processor fees, Staff, Sales tax, Uncategorized expense, Discounts.",
    text: { rows: 4, placeholder: "Delivery: Delivery Income", check: (v) => (qbAccountsOk(v) ? null : "Write each line as one of the names, a colon, then the QuickBooks account, like Delivery: Delivery Income.") },
  },
  {
    key: "booksCorrectionDate",
    label: "Corrections May Use the Original Date",
    help: "Off: a correction (Fix) is always dated today, so it changes the sales tax of the return being made now (today). On: the Fix box also offers the original date when its month is not locked, and says whose sales tax each date changes.",
    choices: [
      { value: "", label: "Off: always today (today)" },
      { value: "choose", label: "On: today or the original date" },
    ],
  },
  {
    key: "booksTaxBasis",
    label: "Count Sales Tax By",
    help: "Date paid: a payment counts in the sales tax period it was paid in (today). Rental date: a booking's money counts in the period of its delivery day, whenever it was paid. Only with your accountant's OK.",
    choices: [
      { value: "", label: "Date paid (today)" },
      { value: "rental", label: "Rental date" },
    ],
    accountant: true,
  },
  {
    key: "taxRoundPerBooking",
    label: "Round Sales Tax Once per Booking (All Days Together)",
    help: "Off: each day of a booking of several days has its sales tax rounded on its own, so the booking can be a cent or two off the rate times its total (today). On: the tax is rounded once on the whole booking and the leftover cent goes on the first day. New prices only, before anything is paid.",
    choices: [
      { value: "", label: "Off: each day rounded (today)" },
      { value: "on", label: "On: once for the whole booking" },
    ],
  },
  {
    key: "booksInvoicePrefixes",
    label: "Invoice Number Prefixes",
    help: "Empty: INV for invoices, Q for quotes and CN for credit notes (today). Write only the ones to change, one per line, like Invoice: HUP. Documents already made keep their numbers.",
    text: { rows: 3, placeholder: "Invoice: INV", check: (v) => (!v.trim() || prefixesOk(v) ? null : "Write each line as Invoice, Quote or Credit note, a colon, then 1 to 6 letters; the three must differ.") },
  },
  {
    key: "booksInvoiceYear",
    label: "Year in the Invoice Number",
    help: "No year: INV-1001, INV-1002 (today). With the year: INV-2027-0001, counting again from 0001 each year.",
    choices: [
      { value: "", label: "No year (today)" },
      { value: "year", label: "With the year" },
    ],
  },
  {
    key: "booksLateFee",
    label: "Late Fee on Overdue Invoices",
    help: "Empty: no late fees (today). For example 25.00 after 30 days, or 1.5% after 30 days. Never added by itself: an overdue invoice shows an Add Late Fee button, which makes a draft invoice for the fee that you check and issue.",
    text: { rows: 1, placeholder: "25.00 after 30 days", check: (v) => (!v.trim() || /^\s*(?:\d{1,4}(?:\.\d{1,2})?|\d{1,2}(?:\.\d{1,2})?%)\s+after\s+\d{1,3}\s+days?\s*$/i.test(v) ? null : "Write it like 25.00 after 30 days, or 1.5% after 30 days.") },
  },
  {
    key: "booksBankBalance",
    label: "Bank Balance From Your Statement",
    help: "The balance on your latest bank statement and its date, like 12,345.67 on 2027-03-31. The balance sheet then shows the books' cash on that day next to it, and the difference. Empty: not shown (today).",
    text: { rows: 1, placeholder: "12,345.67 on 2027-03-31", check: (v) => (!v.trim() || /^\s*-?\$?[\d,]{1,12}(?:\.\d{1,2})?\s+on\s+\d{4}-\d{2}-\d{2}\s*$/i.test(v) ? null : "Write it like 12,345.67 on 2027-03-31.") },
  },
  {
    key: "booksOverpaidExtra",
    label: "Money Paid Above the Total Is",
    help: "When a customer pays more than is left on the booking. A tip (today): the extra is booked as a tip. Owed back to the customer: the extra is its own Overpayment (refund due) entry, not a sale, for you to give back.",
    accountant: true,
    choices: [
      { value: "", label: "A tip (today)" },
      { value: "refund", label: "Owed back to the customer (refund due)" },
    ],
  },
  {
    key: "booksPhoneCardWord",
    label: "Name for Card Payments by Phone",
    help: "What a card payment taken by phone (Sola PhonePay) is called in the books reports and, once Abraham approves the word, on customer statements. Today: the stored code (sola_phonepay) on statements and Sola (phone) in reports.",
    choices: [
      { value: "", label: "As today" },
      { value: "cardByPhone", label: "Card by phone" },
      { value: "cardPhone", label: "Card (phone)" },
      { value: "solaPhonePay", label: "Sola PhonePay" },
      { value: "custom", label: "My own name (below)" },
    ],
  },
  {
    key: "booksPhoneCardCustom",
    label: "My Own Name for Card Payments by Phone",
    help: "Used when Name for Card Payments by Phone is set to My own name. Up to 30 letters, like Card over the phone.",
    text: { rows: 1, placeholder: "Card over the phone", check: (v) => (v.trim().length <= 30 && !/[<>]/.test(v) ? null : "Up to 30 letters, no < or >.") },
  },
  {
    key: "booksTaxPeriodEdit",
    label: "Sales Tax Filing Period Can Be Changed",
    help: "As today: Every Quarter, changed under Bookkeeping Numbers to Once a Year or Every Month only with the accountant's OK ticked. Shown, not editable: the period in force stays and the Numbers form shows it without letting anyone change it.",
    choices: [
      { value: "", label: "As today (only with the accountant's OK)" },
      { value: "shown", label: "Shown, not editable" },
    ],
  },
  {
    key: "booksEntryKinds",
    label: "Entry Types",
    help: "As today: the books' own types (Income, Expense, Refund and the rest); their names can be changed under Wording, and the expense categories under Categories. Owner may add types: the Owner's own types below are offered too. Each is booked as Income or Expense with its name as the category, so every report and the sales tax stay right; the books' own types are never renamed in the data or removed.",
    choices: [
      { value: "", label: "As today (the books' own types)" },
      { value: "ownerAdd", label: "The Owner may add types" },
    ],
  },
  {
    key: "booksExtraKinds",
    label: "The Owner's Own Entry Types",
    help: "Used when Entry Types is set to The Owner may add types. One per line: the name, a colon, and in or out, like \"Bank interest: in\" or \"Owner draw: out\". Up to 10.",
    text: { rows: 4, placeholder: "Bank interest: in", check: (v) => (parseExtraKinds(v) ? null : "One per line, like Bank interest: in (up to 10, letters and spaces).") },
  },
  {
    key: "booksInterestOwnerMoney",
    label: "Bank Interest and Owner Money in the Sales Tax Report",
    help: "Money in with the categories below (bank interest, money the owner put in). As today: counted like any other money in (a sale with no tax is a tax-exempt sale). Not sales: left out of the sales tax report (other income, or the owner's equity). Their own line: shown on a line of their own, as exempt, apart from the counties.",
    accountant: true,
    choices: [
      { value: "", label: "As today" },
      { value: "notSales", label: "Not sales at all", note: "Left out of the sales tax report." },
      { value: "ownLine", label: "Their own tax-exempt line", note: "Shown apart from the counties as Bank Interest and Owner Money." },
    ],
  },
  {
    key: "booksNotSalesCategories",
    label: "Categories That Are Bank Interest or Owner Money",
    help: "Empty: categories with interest, or owner money, owner investment, owner contribution or owner loan in the name. Or write your own, one per line (up to 10).",
    text: { rows: 3, placeholder: "Bank interest", check: (v) => (v.split(/\r?\n/).filter((l) => l.trim()).length <= 10 && v.split(/\r?\n/).every((l) => l.trim().length <= 40) ? null : "Up to 10 lines, each up to 40 letters.") },
  },
  {
    key: "booksChartLock",
    label: "Chart and Opening Cash After the Accountant Approves",
    help: "Who can change the chart of accounts and the opening cash once the accountant's approval is recorded under Ledger Setup. Owner only either way.",
    choices: [
      { value: "", label: "The Owner can still change them (decided)", note: "Abraham's decision (Q58): Owner-only edits." },
      { value: "afterApproval", label: "Locked; the Owner types unlock to change", note: "Each change needs the word unlock typed in the Unlock box." },
      { value: "noUnlock", label: "Locked; no unlock here", note: "Withdraw the approval under Ledger Setup first." },
    ],
  },
  {
    key: "booksOverpaymentName",
    label: "Name for Money Paid Above the Total",
    help: "What the books call money a customer paid above the booking's total that is owed back (not a tip, not taxable; giving it back returns no tax). The entries never change, only the name shown in Bookkeeping and its exports.",
    choices: [
      { value: "", label: "Overpayment (refund due) (as built)" },
      { value: "credit", label: "Customer credit balance" },
      { value: "custom", label: "The accountant's own account name (below)" },
    ],
  },
  {
    key: "booksOverpaymentCustom",
    label: "The Accountant's Name for Overpayments",
    help: "Used when the choice above is the accountant's own account name. Up to 40 letters, like Customer deposits payable.",
    text: { rows: 1, placeholder: "Customer deposits payable", check: (v) => (v.trim().length <= 40 && !/[<>]/.test(v) ? null : "Up to 40 letters, no < or >.") },
  },
  {
    key: "booksMissingOrders",
    label: "Orders Missing From the Books",
    help: "A check that every order's money is in the books (orders made in the dates whose money paid is not the money booked; cancelled orders and test customers left out).",
    choices: [
      { value: "", label: "No check (today)" },
      { value: "report", label: "A report under Reports, read only", note: "Last 3 weeks, 5 weeks, since the opening date, or dates you choose." },
      { value: "weekly", label: "The report, and by email to the Owner each week", note: "Sunday morning; held on Shabbos and Yom Tov." },
      { value: "button", label: "The report, with an Add to Books button (Owner only)", note: "Nothing is booked without the Owner's click." },
      { value: "weeklyButton", label: "The report, the weekly email and the button" },
    ],
  },
  {
    key: "booksDepositCategory",
    label: "Deposits in the Books",
    help: "Only while A Deposit Confirms the Order is on (Owner settings). Each payment is booked as income with its share of the sales tax either way.",
    choices: [
      { value: "", label: "In Bookings, like any payment (today)" },
      { value: "deposit", label: "In their own Deposit category", note: "The first payment that does not pay the whole order; the rest is booked in Bookings." },
    ],
  },
  {
    key: "booksRefundApproval",
    label: "Who Approves Refunds",
    help: "Owner only. Money options start with the Owner's approval of each refund (Books Spec, rule 4).",
    choices: [
      { value: "", label: "The Owner approves every refund (Books Spec rule 4)", note: "Others with Can Refund only prepare a request; nothing is refunded until the Owner approves that exact refund under Refunds." },
      { value: "allowedSecretary", label: "A Secretary the Owner allowed refunds directly (decision of Nov 30)", note: "Owner only. Goes against rule 4; only with Abraham's yes." },
    ],
  },
  {
    key: "booksPaidServices",
    label: "Paid Services Register",
    help: "Owner only. A list of every paid or possibly paid service with its price, terms and the Owner's decision. Approving only records the Owner's yes; nothing is signed up for or turned on here.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "shown", label: "Shown under Settings, with trial and renewal reminders on Overview", note: "Reminders 14 days before a trial ends or a service renews." },
    ],
  },
  {
    key: "booksBankFileTypes",
    label: "Bank File Types",
    help: "The free way to bring in bank and card lines (no bank connection or subscription). The same file imported twice adds nothing.",
    choices: [
      { value: "", label: "CSV only (today)" },
      { value: "csvOfx", label: "CSV, OFX and QFX", note: "OFX and QFX are the Quicken and Money downloads most banks offer; the bank's own transaction ID keeps each line once." },
    ],
  },
  {
    key: "booksReconciliation",
    label: "Statement Reconciliation",
    help: "Reconcile the bank or card account to each statement: beginning and ending balances, every line matched, a record kept for good.",
    choices: [
      { value: "", label: "Off (today)", note: "Bank and Card shows matching only." },
      { value: "on", label: "On: Reconcile to a Statement under Bank and Card", note: "Reconciled only at a zero difference, or with an adjustment the Owner approves with a note. Reopening is Owner only, with a reason." },
    ],
  },
  {
    key: "booksMatchSuggestions",
    label: "Match Suggestions",
    help: "A suggestion under each bank line still waiting, with how sure it is and why. Nothing is matched or booked by itself; a person presses Use, edits it or ignores it.",
    choices: [
      { value: "", label: "No suggestions (today)" },
      { value: "on", label: "Suggestions with how sure they are and why", note: "A books entry with the same amount within 10 days, or the category used before for lines starting with the same word." },
    ],
  },
  {
    key: "booksMoneyGuard",
    label: "Money Guard",
    help: "Owner only. A last check right before any refund (and later any card charge) moves money: it stops unless the Owner approved it.",
    choices: [
      { value: "", label: "Off (today)", note: "The screens' own Owner checks still apply." },
      { value: "on", label: "On: stop any refund or charge the Owner did not approve", note: "A job, webhook or service account is always stopped. An approved refund request must match its order and amount, and is used once." },
    ],
  },
  {
    key: "booksDepositRecognition",
    label: "Deposits for Future Events",
    help: "Needs the accountant's OK. Money received for an event that has not happened yet: counted when received (today), or shown as held until the event. Nothing in the books is changed; these are views for the accountant.",
    accountant: true,
    choices: [
      { value: "", label: "Counted when received (today)" },
      { value: "eventDay", label: "Held until the event day", note: "Reports shows deposits held and income earned by event day next to income received." },
      { value: "eventDone", label: "Held until the order is marked Delivered or Picked Up", note: "The same views; an event day that passed without the mark is flagged." },
    ],
  },
  {
    key: "booksMoneyExceptions",
    label: "Money Exceptions and Daily Reconciliation",
    help: "One list of money a person must look at, and a day-by-day check of payments in the books against card payouts and bank deposits. Read only: nothing is retried, refunded or charged.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Overview", note: "Refunds with no clear answer or failed, refund requests waiting, open chargebacks and disputes, payouts not in the bank, bank deposits not in the books, orders whose money is not all in the books." },
    ],
  },
  {
    key: "booksMoneyDashboard",
    label: "Money Dashboard",
    help: "One card of money numbers on Overview: paid in full, partly paid, balances due, money held for future events, refund requests waiting for you, cash and checks not yet deposited, and card payouts not found in the bank. Read only.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Overview" },
    ],
  },
  {
    key: "booksBookkeeperRole",
    label: "Bookkeeper Role",
    help: "A ready-made role for a bookkeeper: Books only (invoices, payments in the books, expenses, reconciliation and reports, and downloads). No charging cards, refunds, prices, orders, customers, staff, settings or phone screens.",
    choices: [
      { value: "", label: "Not offered (today)" },
      { value: "offered", label: "Offered", note: "Bookkeeping, Settings gets a button for you that adds the role to Staff > Roles once. You give it to a person in Staff." },
    ],
  },
  {
    key: "booksDocCategories",
    label: "Document Expense Categories",
    help: "Adds the expense categories the new documents name that are not on the list yet. The two documents differ on the labor name (question for Abraham). Each name is added once; old entries keep their category.",
    choices: [
      { value: "", label: "Nothing added (today)" },
      { value: "website", label: "Cleaning, Rent and Labor", note: "Website-First document, page 8." },
      { value: "complete", label: "Cleaning, Rent, Payroll and Contractors", note: "Complete Rental System document, page 14." },
    ],
  },
  {
    key: "booksUnitValues",
    label: "Equipment Value and Repairs",
    help: "A report of each equipment unit: what it cost, what it would cost to replace (for insurance), and each time it went for repair, with the reason. The values come from Equipment Units. Never shown on the website.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Reports" },
    ],
  },
  {
    key: "booksBusinessReports",
    label: "Business Reports",
    help: "Three reports for the dates chosen: repeat customers (and what each group paid), quote conversion (bookings made that were booked or lost, and quotes turned into invoices), and how much each item was rented against how much it could have been. Read only.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Reports" },
    ],
  },
  {
    key: "booksRptCustomers",
    label: "Customers Report",
    help: "Bookings, money paid and average order per customer, for the dates chosen. Read only.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Reports", note: "Complete Rental System A754." },
    ],
  },
  {
    key: "booksRptTowns",
    label: "Top Towns Report",
    help: "Bookings and money paid per town, for the dates chosen. Admin only. Read only.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Reports", note: "Complete Rental System A755." },
    ],
  },
  {
    key: "booksRptStaff",
    label: "Sales by Staff Report",
    help: "Bookings and totals by who placed them: the phone line, the website, or the staff member. Read only.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Reports", note: "Complete Rental System A757." },
    ],
  },
  {
    key: "booksRptItems",
    label: "Items Rented Report",
    help: "How many bookings and how many of each item were rented, most to least, including items not rented at all. Read only.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Reports", note: "Complete Rental System A746, A747, A749." },
    ],
  },
  {
    key: "booksRptExpected",
    label: "Money Expected Report",
    help: "Balances still due by event day for the next three months, and each month's bookings ahead: booked, paid and still due. Read only.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Reports", note: "Complete Rental System A761, A762." },
    ],
  },
  {
    key: "booksRptOverpaid",
    label: "Overpaid Bookings Report",
    help: "Bookings where the money kept is more than the total, so you can refund or keep it as you decide. Read only.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Reports", note: "Complete Rental System A766." },
    ],
  },
  {
    key: "booksRptOverdue",
    label: "Overdue Balances Report",
    help: "Bookings whose event day has passed with money still due, oldest first, with the days since the event. Read only.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Reports", note: "Complete Rental System A743." },
    ],
  },
  {
    key: "booksRptFeesTips",
    label: "Delivery Fees and Tips Report",
    help: "Delivery fees and tips in the books per month (less refunds), for the dates chosen. Read only.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Reports", note: "Complete Rental System A758." },
    ],
  },
  {
    key: "booksRptYearCompare",
    label: "Year Against Year Report",
    help: "Income before sales tax each month this year next to the same month last year, with the change. Read only.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Reports", note: "Complete Rental System A745." },
    ],
  },
  {
    key: "booksRptJobCost",
    label: "Profit per Event Report",
    help: "For each event in the dates: the money in the books for it (before sales tax and tips, less refunds), the expenses, contractor pay and card fees entered with its booking number, and what is left. Only costs entered with the booking number count. Read only.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Reports", note: "Complete Rental System A773." },
    ],
  },
  {
    key: "booksRptKpi",
    label: "Business KPIs by Month",
    help: "Per month of event: bookings, booked total, average order, new customers and repeat bookings, for the dates chosen. Read only.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Reports", note: "Complete Rental System A753 and section 16." },
    ],
  },
  {
    key: "booksRptTelecom",
    label: "Phone and Text Costs Report",
    help: "The phone and text bills entered as expenses (a category with phone or telecom in its name) per month, with the taxes and fees on them. Reading Twilio's own usage report is a question for Abraham and is not built. Read only.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Reports", note: "Complete Rental System A785." },
    ],
  },
  {
    key: "booksRptRouteCost",
    label: "Delivery Day Costs Report",
    help: "Per delivery day: stops (deliveries and pickups), miles from the mileage log, fuel and vehicle expenses and labor entered that day, and the cost per stop. No rate per mile is guessed. Read only.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Reports", note: "Complete Rental System A550." },
    ],
  },
  {
    key: "booksRestoreTest",
    label: "Backup Restore Test Reminder",
    help: "Books Spec P0-11: a reminder on Overview every 3 months to test that the books can be restored from a backup (open a backup copy and check a few entries and files). Nothing is restored or changed by itself.",
    choices: [
      { value: "", label: "No reminder (today)" },
      { value: "quarterly", label: "Every 3 months", note: "Due 3 months after the last test day entered below, or now if none is entered." },
    ],
  },
  {
    key: "booksRestoreTestedOn",
    label: "Last Restore Test",
    help: "The day the last restore test was done, like 2026-12-03.",
    text: { rows: 1, placeholder: "2026-12-03", check: (v) => (!v.trim() || /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? null : "Enter the day like 2026-12-03.") },
    showWhen: ["booksRestoreTest", "quarterly"],
  },
  {
    key: "booksBackupPlan",
    label: "Backup Plan (RPO and RTO)",
    help: "For the record: how much work could be lost at most (RPO, for example 1 day) and how fast the books must be back (RTO, for example 1 business day), where the copies are kept, and who tests them.",
    text: { rows: 3, placeholder: "RPO: 1 day. RTO: 1 business day. Copies: database backups and the Books files copy in storage. Tested by: the Owner.", check: (v) => (v.length > 1000 ? "Keep it under 1,000 letters." : null) },
    showWhen: ["booksRestoreTest", "quarterly"],
  },
  {
    key: "booksCloseChecklist",
    label: "Month Close Checklist",
    help: "Before a month is locked: bank lines not matched, the statement not reconciled, cash and checks not deposited, bills due and not paid, overdue invoices, refund requests waiting, expenses with no receipt, and card payouts not in the bank.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "show", label: "Shown before locking", note: "A month can still be locked with items open." },
      { value: "block", label: "Shown, and a month locks only when nothing is open", note: "Overdue customer invoices never block." },
    ],
  },
  {
    key: "booksConfirmAgain",
    label: "Confirm Again Before Reopening",
    help: "Reopening a locked month or a reconciled statement. Today: a reason and an \"Are you sure\" box. A one-time code by text is not offered (texts cost money).",
    choices: [
      { value: "", label: "Reason and \"Are you sure\" (today)" },
      { value: "typed", label: "Also type the month or statement date", note: "Overview then lists what was reopened in the last 60 days and not closed again." },
    ],
  },
  {
    key: "booksEntryStatus",
    label: "Entry Status Column",
    help: "The Ledger shows each entry's stage (Posted, Correction, Corrected, Matched to Bank, Reconciled, Month Closed) and the day it was recorded (its posting date) next to its own date. Read only; nothing in the books changes.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on the Ledger" },
    ],
  },
  {
    key: "booksLegalName",
    label: "Business Legal Name",
    help: "For the accountant's reports (print view and the About sheet in Excel). Empty (today): reports show Hup Up Attractions only.",
    text: { rows: 1, placeholder: "The legal name on the business papers", check: (v) => (v.length > 200 ? "Keep it under 200 letters." : null) },
  },
  {
    key: "booksDba",
    label: "Doing Business As",
    help: "The name the business uses with customers, when it is not the legal name. Shown on the accountant's reports with the legal name.",
    text: { rows: 1, placeholder: "Hup Up Attractions", check: (v) => (v.length > 200 ? "Keep it under 200 letters." : null) },
  },
  {
    key: "booksBusinessAddress",
    label: "Business Address for Reports",
    help: "Shown on the accountant's reports only (never on the website). Empty (today): no address on reports.",
    text: { rows: 2, placeholder: "Street, town, state and ZIP code", check: (v) => (v.length > 300 ? "Keep it under 300 letters." : null) },
  },
  {
    key: "booksSetupHelper",
    label: "Books Setup Helper",
    help: "Settings shows what is done and what is left to set up the books, and a form for the opening balances (bank, cards, cash, money customers owe, bills owed, equipment, loans, owner's equity). The opening entry must balance and is posted the normal way.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Settings" },
    ],
  },
  {
    key: "booksProtectAccounts",
    label: "Protect Accounts in Use",
    help: "An account with posted entries keeps its type and cannot be turned off, so past reports do not change.",
    choices: [
      { value: "", label: "Accounts can be changed (today)" },
      { value: "on", label: "Accounts in use are protected", note: "Add a new account instead of changing one in use." },
    ],
    accountant: true,
  },
  {
    key: "booksBankFileDetails",
    label: "Bank File Details",
    help: "For CSV bank files: pending lines are left out (they come in once posted), the posting date is used when the file has one, and the bank's own transaction ID is kept on each line (OFX files already keep it).",
    choices: [
      { value: "", label: "Every line, first date column (today)" },
      { value: "on", label: "Leave out pending, use the posting date, keep the bank ID", note: "A line imported before this is turned on may come in once more with its ID: ignore the older one." },
    ],
  },
  {
    key: "booksBankLineTools",
    label: "Bank Line Tools",
    help: "More ways to settle a bank or card line: Split it into several categories, mark it (and its pair on the other account) as a Transfer between your own accounts, or Flag it for the Owner with a question.",
    choices: [
      { value: "", label: "Match, Ignore and Add to Books (today)" },
      { value: "on", label: "Also Split, Transfer and Flag for Owner" },
    ],
  },
  {
    key: "booksDuplicateBills",
    label: "Duplicate Bill Check",
    help: "A new bill with the same vendor and amount dated within 7 days (or the number in Duplicate Check Days) of one already entered (not voided) stops until \"This is a different bill\" is ticked.",
    choices: [
      { value: "", label: "No check (today)" },
      { value: "warn", label: "Stop and ask" },
    ],
  },
  {
    key: "booksBillApprovalOver",
    label: "Bills Needing the Owner's OK",
    help: "A bill at or above this amount can be paid only after the Owner approves it (Bills tab). Empty (today): no approval step.",
    text: { rows: 1, placeholder: "500.00", check: (v) => (!v.trim() || /^\$?\d{1,7}(\.\d{1,2})?$/.test(v.trim().replace(/,/g, "")) ? null : "Enter an amount, for example 500.00, or leave it empty.") },
  },
  {
    key: "booksRecords",
    label: "Books Records",
    help: "One list on Settings for collection notes, staff reimbursement requests (the Owner approves; paying is recorded in Expenses as usual), insurance policies and claims, permits, inspections, certificates and vehicle registrations, vendors (terms, W-9 date, 1099) and purchase orders, with reminders before one ends (30 days, or the number in Policy and Permit Reminder Days). Nothing renews, pays or claims by itself.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Settings, with reminders" },
    ],
  },
  {
    key: "booksTaxChecklist",
    label: "Sales Tax Pre-Filing Checklist",
    help: "Each ended period on the Tax tab shows what to check before filing: bank lines not matched, bookings not in the books, exempt sales with no certificate, towns on no county list, refunds, months not locked. A period with no sales says the $0 return is still due.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown before filing" },
    ],
  },
  {
    key: "booksPlanning",
    label: "Budget and Cash Forecast",
    help: "Reports shows the month's budget against what was spent, a 90-day cash forecast by week, and a free-to-spend estimate, each with its assumptions. Estimates from the books, never the bank balance.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Reports" },
    ],
  },
  {
    key: "booksBudget",
    label: "Monthly Budget",
    help: "One line per expense category: Category = amount for a month (for example Fuel = 400.00). The category is spelled as in Expenses.",
    text: { rows: 6, placeholder: "Fuel = 400.00\nRepairs = 250.00", check: (v) => parseBudget(v).error },
    showWhen: ["booksPlanning", "on"],
  },
  {
    key: "booksCashCushion",
    label: "Cash Cushion",
    help: "Money always kept aside; taken off the free-to-spend estimate. Empty: none.",
    text: { rows: 1, placeholder: "2000.00", check: (v) => (!v.trim() || /^\$?[\d,]{1,10}(\.\d{1,2})?$/.test(v.trim()) ? null : "Enter an amount, for example 2000.00, or leave it empty.") },
    showWhen: ["booksPlanning", "on"],
  },
  {
    key: "booksDisasterExport",
    label: "Full Books Export",
    help: "The Owner can download every Books table as CSV files with a data dictionary and a file list (one zip), to rebuild the books anywhere if this system is ever lost. Each download is logged.",
    choices: [
      { value: "", label: "Not offered (today)" },
      { value: "on", label: "Offered to the Owner on Settings" },
    ],
  },
  {
    key: "booksCashCount",
    label: "End-of-Day Cash Count",
    help: "Payments shows a form to enter the cash counted at the end of the day, against the cash the books expect, with the amount over or short. A supervisor (the Owner, or a manager who did not count it) reviews each count. Nothing in the books changes.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Payments" },
    ],
  },
  {
    key: "booksSupplies",
    label: "Supplies Stock",
    help: "Equipment shows consumable supplies apart from rental equipment: on hand, reserved, available, damaged, the reorder point and a low-stock reminder. Stock never goes below zero unless the Owner overrides with a reason. Nothing is ordered by itself.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Equipment" },
    ],
  },
  {
    key: "booksTaxFilingDetails",
    label: "Sales Tax Filing Details",
    help: "A filed sales tax period also takes who prepared and reviewed it and the proof (the confirmation page), and an amended return is recorded next to the original, never replacing it. Nothing is filed or paid from here.",
    choices: [
      { value: "", label: "Date, confirmation and amount (today)" },
      { value: "on", label: "Also preparer, reviewer, proof and amended returns" },
    ],
  },
  {
    key: "booksUseTaxCategories",
    label: "Use Tax Categories",
    help: "Expense categories to check for use tax (purchases with no sales tax paid), separated by commas, spelled as in Expenses. Empty (today): not checked. The Tax tab then lists them per period with the estimated use tax; the accountant decides.",
    text: { rows: 1, placeholder: "Equipment, Supplies", check: (v) => (v.length > 500 ? "Keep it under 500 letters." : null) },
  },
  {
    key: "booksUseTaxRate",
    label: "Use Tax Rate (Percent)",
    help: "The rate used for the use tax estimate, as the accountant gives it (for example 8.125).",
    text: { rows: 1, placeholder: "8.125", check: (v) => (!v.trim() || /^\d{1,2}(\.\d{1,4})?%?$/.test(v.trim()) ? null : "Enter a percent, for example 8.125.") },
  },
  {
    key: "booksHealthCheck",
    label: "Books Check",
    help: "Overview lists what looks wrong: possible duplicate payments, invoices and bills, journal entries that do not balance, expenses with no category, refunds over the money paid on a booking, and expenses over 3 times the usual for their category (numbers in Duplicate Check Days, Duplicate Payment Days and Unusual Expense Rule). Each is for a person to look at; nothing is changed.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Shown on Overview" },
    ],
  },
  {
    key: "booksRetentionYears",
    label: "Keep Books Files for (Years)",
    help: "Empty (today): receipts and certificates are kept for good and nothing is listed. A number from 3 to 30: Settings lists the Owner the files older than that, for review. Nothing is ever deleted here. Ask the accountant how long to keep them.",
    text: { rows: 1, placeholder: "7", check: (v) => (!v.trim() || /^(?:[3-9]|[12]\d|30)$/.test(v.trim()) ? null : "Enter a number of years from 3 to 30, or leave it empty.") },
  },
  {
    key: "booksCustomerGroups",
    label: "Customer Groups",
    help: "A parent with its locations, one line each: Parent = Member; Member (names as on the bookings and invoices), for example a school district and its schools. Reports then shows each group's money paid and still owed. Customer records are not changed.",
    text: { rows: 4, placeholder: "School District = First School; Second School", check: (v) => (v.length > 4000 ? "Keep it under 4,000 letters." : parseGroups(v).error) },
  },
  {
    key: "booksQuoteExpiry",
    label: "Quotes Expire",
    help: "Whether a quote is good only until its due date. After that it shows Expired and does not become an invoice; a new quote is made with today's prices. Quotes are never changed in place: a new quote is made and both are kept.",
    choices: [
      { value: "", label: "Quotes never expire (today)" },
      { value: "dueDate", label: "Good until the quote's due date" },
    ],
  },
  {
    key: "booksInvoiceTracking",
    label: "Invoice Tracking",
    help: "Whether Bookkeeping, Invoices shows when the customer opened the invoice link we sent (first and last time). Nothing the customer sees changes. Bounced emails are not reported back by the email service, so they are not shown.",
    choices: [
      { value: "", label: "Not tracked (today)" },
      { value: "views", label: "Show when the customer opened it" },
    ],
  },
  {
    key: "booksExemptReview",
    label: "Exempt Certificate Check",
    help: "Whether Overview reminds you about tax exempt bookings in the next 30 days whose certificate is missing or older than this many years. Empty: no reminder (today). Ask your accountant how long a certificate counts. Nothing is changed by itself.",
    text: { rows: 1, placeholder: "Years, 1 to 10 (empty: off)", check: (v) => (!v.trim() || (/^\d{1,2}$/.test(v.trim()) && +v >= 1 && +v <= 10) ? null : "Type a number of years from 1 to 10, or leave it empty.") },
  },
  {
    key: "booksStatementStyles",
    label: "Statement Styles",
    help: "Which styles the customer statement page offers. Today: every invoice, credit note and payment with a running balance. All three: also balance forward (everything before a date as one opening line) and open item (only the invoices still owed). The new line words wait for Abraham's OK before a statement in those styles is given to a customer.",
    choices: [
      { value: "", label: "Every transaction (today)" },
      { value: "all", label: "Also balance forward and open item" },
    ],
  },
  {
    key: "booksChargebackCases",
    label: "Chargeback Cases",
    help: "Whether each open chargeback has a case: the card company's deadline for proof, a checklist of the proof you have, and the day it was sent. Overview reminds you 7 days before the deadline. Nothing is sent to the card company from here.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Show the case and remind before the deadline" },
    ],
  },
  {
    key: "booksAccountPanel",
    label: "Customer Account Panel",
    help: "Whether a customer's statement page in Admin starts with one panel: invoiced, paid, credit notes, refunds, balance, the oldest unpaid due date and days overdue. Not printed. Nothing in the books changes.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Show the account panel" },
    ],
  },
  {
    key: "booksBillLines",
    label: "Bill Lines",
    help: "Whether each open bill can have its lines (what was bought and each amount), the sales tax on the bill and the purchase order it fills. The lines must add up to the bill. Nothing in the books changes; payments stay as they are.",
    choices: [
      { value: "", label: "One amount per bill (today)" },
      { value: "on", label: "Lines and purchase order on each bill" },
    ],
  },
  {
    key: "booksReview1099",
    label: "1099 Review",
    help: "Whether Bookkeeping, People shows the year-end 1099 review: each person's payments by way of paying, card payments apart (the card company reports those), and checks for a missing W-9 date, a vendor marked no 1099, a corporation, and names that look like the same person. Ask your accountant first. Nothing is filed from here.",
    choices: [
      { value: "", label: "Yearly totals only (today)" },
      { value: "on", label: "Show the 1099 review" },
    ],
    accountant: true,
  },
  {
    key: "booksWorkerRecords",
    label: "Worker Records",
    help: "Whether Bookkeeping, People shows the Owner each staff member's hourly rate, hours logged in the year and their value at the rate, what was paid in the year, the last payment and how. Only the Owner sees it. Logged time never becomes pay by itself.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Show worker records to the Owner" },
    ],
  },
  {
    key: "booksImportUndo",
    label: "Undo a Statement Upload",
    help: "Whether Bookkeeping, Bank lists the last statement uploads with a button to undo one uploaded by mistake. Nothing is deleted: its lines are set aside as ignored and the matches made at upload are let go. Not allowed once a line was matched by a person, reconciled or is in a locked month.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Show the last uploads with Undo" },
    ],
  },
  {
    key: "booksEquipmentDetails",
    label: "Equipment Details",
    help: "Whether each piece of equipment has an asset tag, category, serial number, condition, where it is kept, an in-service date and a salvage value. With it, depreciation starts at the in-service date and stops at the salvage value. Ask your accountant first.",
    choices: [
      { value: "", label: "Not used: from the purchase date down to zero (today)" },
      { value: "on", label: "Use the details" },
    ],
    accountant: true,
  },
  {
    key: "booksPayback",
    label: "Item Payback",
    help: "Whether Bookkeeping, Equipment shows how much of each rental item's cost is paid back so far and the months still to go at the average so far, with the assumptions written next to it. A report only.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Show item payback" },
    ],
  },
  {
    key: "booksSeasonReport",
    label: "Income by Season",
    help: "Whether Reports shows rental income by Jewish calendar season of the event date: Chol Hamoed Sukkos and Pesach, Chanukah, Purim, Lag Baomer, Sefirah, the Three Weeks, Bein Hazmanim, Elul, and otherwise summer or winter. A report only.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Show income by season" },
    ],
  },
  {
    key: "booksVehicleCategories",
    label: "Vehicle Expense Categories",
    help: "The expense categories that are vehicle costs (fuel, repairs, insurance, registration), separated by commas, spelled as in Expenses. Empty (today): not shown. Mileage then shows the vehicle cost per mile for the dates. The mileage rate is not added on top.",
    text: { rows: 1, placeholder: "Fuel, Vehicle Repairs, Vehicle Insurance", check: (v) => (v.length > 500 ? "Keep it under 500 letters." : null) },
  },
  {
    key: "booksMonthEndPackage",
    label: "Month-End Package",
    help: "Whether Reports offers a month-end package for the accountant: one zip with profit and loss, the balance sheet, sales tax, expenses, money owed both ways, refunds, payouts, the ledger, bank lines not matched yet, the QuickBooks files and the month's receipts. Each download is logged.",
    choices: [
      { value: "", label: "Not offered (today)" },
      { value: "on", label: "Offer the month-end package" },
    ],
  },
  {
    key: "booksAlertsOver",
    label: "Alert Amount",
    help: "An amount for the Owner's alerts on Overview: in the last 7 days (or the Alert Look-Back Days below), an expense, bill or refund at or over it, any refund that failed, the cash forecast going below zero (with Planning on), and a vendor entered again with different payment details. Empty (today): no alerts. Shown on Overview, not sent.",
    text: { rows: 1, placeholder: "1000.00", check: (v) => (!v.trim() || /^\$?[\d,]+(\.\d{1,2})?$/.test(v.trim()) ? null : "Type an amount like 1000.00, or leave it empty.") },
  },
  {
    key: "booksAlertsDays",
    label: "Alert Look-Back Days",
    help: "How many days back the Owner's alerts look. Empty: 7 (today). 1 to 90.",
    text: { rows: 1, placeholder: "7", check: (v) => parseDays(v, 1, 90).error },
  },
  {
    key: "booksFreeToSpendDays",
    label: "Free to Spend Bill Days",
    help: "How many days ahead Free to Spend (Reports, Budget and Cash Forecast) takes off open bills. Empty: 30 (today). 1 to 90.",
    text: { rows: 1, placeholder: "30", check: (v) => parseDays(v, 1, 90).error },
  },
  {
    key: "booksDocPriceQty",
    label: "Document Prices and Quantities",
    help: "New plan A435. Shown (today): invoices, quotes and credit notes show each line's quantity and price. Hidden: only each line's amount and the totals show.",
    choices: [
      { value: "", label: "Shown (today)" },
      { value: "hidden", label: "Hidden" },
    ],
  },
  {
    key: "booksDocDescriptions",
    label: "Document Line Details",
    help: "New plan A436. Shown (today): the small line under each item (its date or second-day note). Hidden: the item name only.",
    choices: [
      { value: "", label: "Shown (today)" },
      { value: "hidden", label: "Hidden" },
    ],
  },
  {
    key: "booksDocEventInfo",
    label: "Document Event Details",
    help: "New plan A439. Not shown (today). Shown: a document made from a booking shows its guest count and event type under Bill To, as Guests: 150 and Event: Birthday party. Draft words: they show only once Document Words Approved has event.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "shown", label: "Shown" },
    ],
  },
  {
    key: "booksDocSender",
    label: "Document Sender",
    help: "New plan A440. Not shown (today). Shown: the name of the staff member who made the document, as Prepared by Sarah. Draft words: they show only once Document Words Approved has sender.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "shown", label: "Shown" },
    ],
  },
  {
    key: "booksDocCustomFields",
    label: "Document Custom Fields",
    help: "New plan A442. Empty (today): none. Write your own lines, one per line, like Permit number: 12345: they print on every invoice, quote and credit note, and each document's page in Admin can add its own lines. These are your own words.",
    text: { rows: 3, placeholder: "Permit number: 12345", check: (v) => (v.trim() ? parseDocFieldLines(v) : null) },
  },
  {
    key: "booksDocLanguage",
    label: "Document Language",
    help: "New plan A444. English (today). Spanish or French: the fixed words on invoices, quotes and credit notes in that language (the business name, phone, website, email and tagline stay as they are). Draft translations: they show only once Document Words Approved has es or fr.",
    choices: [
      { value: "", label: "English (today)" },
      { value: "es", label: "Spanish" },
      { value: "fr", label: "French" },
    ],
  },
  {
    key: "booksDocWordsApproved",
    label: "Document Words Approved",
    help: "Abraham's approval of the draft document words, by group, separated by commas: event (Guests: and Event: lines), sender (Prepared by), terms (Terms: Net 30), es (Spanish), fr (French), cancelled (a cancelled booking's invoice: the Cancelled and Void badges, the credit note and refund due lines), termsline (the Rental terms line on invoices), phonecard (the name for card payments by phone on the customer statement). Empty (today): none approved, so the documents stay in today's words. The draft words are listed on Settings, Document Words.",
    text: { rows: 1, placeholder: "event, sender", check: (v) => docApprovedProblem(v) },
  },
  {
    key: "booksUsageAlerts",
    label: "Usage Alerts",
    help: "New plan CR-B161 and CR-B165. Off (today). On: each paid service can have a monthly limit (dollars, texts, minutes or orders) and which site it is billed for (live, test or both); each month's usage is typed in on Settings, and an alert shows on Overview and in the Books alerts at each level reached, before the limit. The Owner marks the monthly usage review done. Nothing is bought or changed at any service.",
    choices: [
      { value: "", label: "Off (today)" },
      { value: "on", label: "On" },
    ],
  },
  {
    key: "booksUsageAlertLevels",
    label: "Usage Alert Levels",
    help: "Empty: 50, 75 and 90 percent of a service's monthly limit. Or your own, up to 5, like 60, 80, 95.",
    text: { rows: 1, placeholder: "50, 75, 90", check: (v) => usageLevelsProblem(v) },
    showWhen: ["booksUsageAlerts", "on"],
  },
  {
    key: "booksCostPackets",
    label: "Cost Approval Packets",
    help: "New plan CR-B164. Not shown (today). Shown: Settings shows one printable card per paid service with its base fee, rate per order, free tier, the monthly cost at 100, 500 and 1,000 orders a month, overage, cancellation and privacy, for your approval before any paid service is turned on.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "shown", label: "Shown" },
    ],
  },
  {
    key: "booksGiftCards",
    label: "Gift Cards",
    help: "New plan A100. Ask the accountant first. Today: a gift card sold is counted like any money in (in the sales tax report). Taxed when used: money in under the category Gift Card Sale is left out of the sales tax report and shown as gift cards still to be used; a booking paid with a gift card (payment method gift card) has its own sales tax as always.",
    choices: [
      { value: "", label: "Like any money in (today)" },
      { value: "atRedemption", label: "Not taxed when sold, taxed when used" },
    ],
    accountant: true,
  },
  {
    key: "booksGiftSoldFrom",
    label: "Gift Cards Sold Counted From",
    help: "Books audit (the accountant's question). The Gift Cards card adds cards issued in Payments, Gift Cards and money in typed under the category Gift Card Sale. If staff do both for the same card, it is counted twice (the card lists possible pairs). Both (today) or only the cards issued in Payments. Ask the accountant first. Only changes the Gift Cards card; nothing in the books changes.",
    choices: [
      { value: "", label: "Both (today)" },
      { value: "payments", label: "Only cards issued in Payments" },
    ],
    showWhen: ["booksGiftCards", "atRedemption"],
    accountant: true,
  },
  {
    key: "booksPnlPercent",
    label: "P&L Percent of Income",
    help: "Books ideas #1 (Dec 4, 2026). The Profit and Loss by month is already built (Reports, download or print). Off (today). Net profit: adds the net profit as a percent of income for each month. Every line: also each expense line and the total expenses. Only the download changes; nothing in the books changes.",
    choices: [
      { value: "", label: "Off (today)" },
      { value: "net", label: "Net profit" },
      { value: "all", label: "Every line" },
    ],
  },
  {
    key: "booksReceiptCamera",
    label: "Receipt Camera",
    help: "Books ideas #2 (Dec 4, 2026). Add Expense already takes a receipt photo or PDF and keeps it with the expense. File picker (today): the phone asks camera or file. Add Expense: the receipt field opens the back camera first (photos only, no PDF there). Every file field: all Books file fields do (bills, statements and proofs too; photos only, no PDF).",
    choices: [
      { value: "", label: "File picker (today)" },
      { value: "expense", label: "Add Expense" },
      { value: "all", label: "Every file field" },
    ],
  },
  {
    key: "booksItemCostCategories",
    label: "Item Costs by Category",
    help: "Books ideas #4 (Dec 4, 2026). Costs per item are already built: an expense with the rental item chosen counts as that item's repairs. Off (today): one Repairs column. On: Income by Item and the By Item download also split each item's costs by expense category (for example repairs and cleaning).",
    choices: [
      { value: "", label: "Off (today)" },
      { value: "on", label: "On" },
    ],
  },
  {
    key: "booksByItemOrder",
    label: "By Item Order",
    help: "Books ideas #5 (Dec 4, 2026). Profit per item is already built (Income by Item and the By Item download). Income (today): most income first. Profit: most profit first. Margin: profit as a percent of income first, with a column for it in the download. Costs: most repair costs first.",
    choices: [
      { value: "", label: "Income (today)" },
      { value: "profit", label: "Profit" },
      { value: "margin", label: "Margin" },
      { value: "cost", label: "Costs" },
    ],
  },
  {
    key: "booksRptVendors",
    label: "Vendor List",
    help: "Books ideas #7 (Dec 4, 2026). Off (today). By vendor: Reports, Accounting Downloads has a Vendor List: each supplier with what was bought (categories and rental items), the number of purchases, the total paid, the first and last purchase, and open bills beside it (not in the total). By vendor and category: one line per supplier and category. From the expenses in the dates; sales tax payments are left out.",
    choices: [
      { value: "", label: "Off (today)" },
      { value: "vendor", label: "By vendor" },
      { value: "category", label: "By vendor and category" },
    ],
  },
  {
    key: "booksYearEndPdf",
    label: "Year-End PDF",
    help: "Books ideas #8 (Dec 4, 2026). The year-end package for the accountant is already built (Excel reports, QuickBooks files and receipts in one zip). Excel only (today). Summary PDF: adds one PDF with the profit and loss and the balance sheet. Every report: also a PDF beside every Excel report.",
    choices: [
      { value: "", label: "Excel only (today)" },
      { value: "summary", label: "Summary PDF" },
      { value: "all", label: "Every report" },
    ],
  },
  {
    key: "booksCashByStaff",
    label: "Cash by Staff",
    help: "Books ideas #10 (Dec 4, 2026). The end-of-day cash count is already built (End-of-Day Cash Count). Off (today). Today: Payments shows the cash each staff member entered today. Until deposited: the cash each one entered that is not deposited yet (needs Track Cash and Checks Until Deposited; else the same as Today). By the person who entered each payment. Read only.",
    choices: [
      { value: "", label: "Off (today)" },
      { value: "day", label: "Today" },
      { value: "open", label: "Until deposited" },
    ],
  },
  {
    key: "booksTipSplit",
    label: "Tip Split",
    help: "New plan A626. Not split (today): tips stay in the books as the business's money. Evenly: Reports shows each booking's tips split evenly among its delivery and pickup drivers and helpers. Delivery crew: all to the delivery driver and helper. A report only: nothing is paid and nothing goes to payroll by itself.",
    choices: [
      { value: "", label: "Not split (today)" },
      { value: "even", label: "Evenly among the crew" },
      { value: "delivery", label: "To the delivery crew" },
    ],
  },
  {
    key: "booksVendorContracts",
    label: "Vendor Contracts",
    help: "New plan A833. Off (today). On: Settings keeps each supplier contract (what it covers, start and end dates, amount, renewal, notes); contracts ending within 30 days show on Overview. Ending a contract keeps it.",
    choices: [
      { value: "", label: "Off (today)" },
      { value: "on", label: "On" },
    ],
  },
  {
    key: "booksVendorEmails",
    label: "Vendor Email Templates",
    help: "New plan A835. Off (today). On: Settings keeps your own email wordings for suppliers; one fills in {vendor}, {date} and {business} and opens in your own email program. Nothing is sent from here, and never to customers.",
    choices: [
      { value: "", label: "Off (today)" },
      { value: "on", label: "On" },
    ],
  },
  {
    key: "booksPdfAttach",
    label: "Attach the Document as a PDF",
    help: "New plan A441. Link only (today): the invoice or quote email carries the link to the customer's page. Also a PDF: it also carries the document as a PDF, in the same words (Settings, Wording). An email kept for after Shabbos or Yom Tov goes with the link only.",
    choices: [
      { value: "", label: "Link only (today)" },
      { value: "on", label: "Also a PDF" },
    ],
  },
  {
    key: "booksRptInventory",
    label: "Inventory Download",
    help: "New plan A236. Off (today). On: Reports has an Inventory download (Excel or CSV) with every item's category, units owned, price, size and image link.",
    choices: [
      { value: "", label: "Off (today)" },
      { value: "on", label: "On" },
    ],
  },
  {
    key: "booksDocItemPhotos",
    label: "Document Item Photos",
    help: "New plan A418. Not shown (today): items are listed by name. Shown: each item's photo shows beside its line on invoices and quotes (the logo is on every document already).",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "shown", label: "Shown" },
    ],
  },
  {
    key: "booksTimeClock",
    label: "Time Clock",
    help: "New plan A620. Off (today). On: Settings has a time clock for staff hours: clock in, breaks and clock out, each change kept in the log. Only the Owner fixes a shift, with a reason. Hours are a record only: they never become payroll by themselves and nobody is paid from here.",
    choices: [
      { value: "", label: "Off (today)" },
      { value: "on", label: "On" },
    ],
  },
  {
    key: "booksStaffItemCost",
    label: "Staff Cost per Item",
    help: "New plan A633. Off (today). On: Reports shows the Owner each day's clocked hours at each person's hourly rate, shared over the items on that day's bookings by their rental amount. Needs the Time Clock. A report only.",
    choices: [
      { value: "", label: "Off (today)" },
      { value: "on", label: "On" },
    ],
  },
  {
    key: "booksCommissions",
    label: "Commissions",
    help: "New plan A622. Empty (today): no commissions. Or one line per staff member, like Sarah: 5%. Reports then shows the Owner each person's commission on the bookings they took, before sales tax. A report only: nothing is paid.",
    text: { rows: 3, placeholder: "Sarah: 5%", check: (v) => (v.trim() ? staffRateProblem(v, 2) : null) },
  },
  {
    key: "booksContractorSplit",
    label: "Contractor Split by Item",
    help: "New plan A623. Empty (today): no split. Or one line per rule, like Castle: Moshe: 30%. Reports then shows the Owner each rule's share of that item's rentals. A report only: nothing is paid.",
    text: { rows: 3, placeholder: "Castle: Moshe: 30%", check: (v) => (v.trim() ? staffRateProblem(v, 3) : null) },
  },
  {
    key: "booksIncomeByCategory",
    label: "Income Account by Category",
    help: "New plan A776. Empty (today): all rentals go to one income account. Or one line per category, like Bounce Houses: Bounce House Income. Reports then has an Income by Account download that splits each booking payment's rentals over those accounts. The books and the QuickBooks files stay as they are.",
    text: { rows: 3, placeholder: "Bounce Houses: Bounce House Income", check: (v) => (v.trim() ? categoryAccountsProblem(v) : null) },
  },
  {
    key: "booksPoExport",
    label: "Purchase Orders in Accounting Downloads",
    help: "New plan A779. Off (today). On: Reports has a Purchase Orders download for the accountant (number, vendor, items, amount, status). A purchase order is not money in the books; the bill is.",
    choices: [
      { value: "", label: "Off (today)" },
      { value: "on", label: "On" },
    ],
  },
  {
    key: "booksTaxOverrideFlag",
    label: "Flag Tax Overrides",
    help: "New plan A781. Off (today). On: Reports has a Tax Overrides download listing booking payments with no sales tax (a tax-exempt booking or entry, or a taxable booking with no tax), for the accountant to check.",
    choices: [
      { value: "", label: "Off (today)" },
      { value: "on", label: "On" },
    ],
  },
  {
    key: "booksOrderListDue",
    label: "Amount Due on the Order List",
    help: "New plan A765. Off (today). On: the Orders list shows what is still due under each booking's payment status.",
    choices: [
      { value: "", label: "Off (today)" },
      { value: "on", label: "On" },
    ],
  },
  {
    key: "booksRptFulfillment",
    label: "Fulfillment Download",
    help: "New plan A769. Off (today). On: Reports has a Fulfillment download: each day, the items going out and coming back, with quantities.",
    choices: [
      { value: "", label: "Off (today)" },
      { value: "on", label: "On" },
    ],
  },
  {
    key: "booksContractRemindDays",
    label: "Contract Reminder Days",
    help: "How many days before a vendor contract ends it shows on Overview. Empty: 30 (today). 1 to 180.",
    text: { rows: 1, placeholder: "30", check: (v) => parseDays(v, 1, 180).error },
    showWhen: ["booksVendorContracts", "on"],
  },
  {
    key: "booksCostScenarios",
    label: "Cost Packet Order Counts",
    help: "The orders a month each cost packet works out. Empty: 100, 500 and 1,000 (today). Or up to 5 of your own, like 50, 200, 800.",
    text: { rows: 1, placeholder: "100, 500, 1000", check: (v) => costScenariosProblem(v) },
    showWhen: ["booksCostPackets", "shown"],
  },
  {
    key: "booksTimeClockSelf",
    label: "Staff Clock Themselves",
    help: "Books staff only (today): the time clock is in Bookkeeping, Settings. Every staff member: drivers, helpers and the office also clock themselves in and out (only themselves) on the My Time Clock page, at /admin/clock. Hours are a record only and never become payroll by themselves.",
    choices: [
      { value: "", label: "Books staff only (today)" },
      { value: "on", label: "Every staff member" },
    ],
    showWhen: ["booksTimeClock", "on"],
  },
  {
    key: "booksExpectedWindow",
    label: "Money Expected Window",
    help: "New plan A762. Next 92 days (today). This quarter: from today to the end of this calendar quarter. Next quarter: the whole next calendar quarter (January to March, April to June, July to September, October to December).",
    choices: [
      { value: "", label: "Next 92 days (today)" },
      { value: "thisQuarter", label: "This quarter" },
      { value: "nextQuarter", label: "Next quarter" },
    ],
    showWhen: ["booksRptExpected", "on"],
  },
  {
    key: "booksQuoteValidDays",
    label: "Quote Good for (Days)",
    help: "New plan A420. Empty (today): a quote's good-until date uses the payment terms, like an invoice. Or a number of days, 1 to 365: the new-document forms show Quote Good for (Days), and a quote uses it.",
    text: { rows: 1, placeholder: "30", check: (v) => parseDays(v, 1, 365).error },
  },
  {
    key: "booksDocNamedTerms",
    label: "Named Payment Terms",
    help: "New plan A72. Not shown (today): an invoice shows its due date. Shown: an invoice also says its terms by name, like Terms: Net 30, or Terms: Due on receipt when the terms are 0 days. Draft words: they show only once Document Words Approved has terms.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "shown", label: "Shown" },
    ],
  },
  {
    key: "booksDepositLateDays",
    label: "Unmatched Deposit Days",
    help: "How many days a bank deposit can stay unmatched to the books before it is listed under Money Exceptions. Empty: 7 (today). 1 to 60.",
    text: { rows: 1, placeholder: "7", check: (v) => parseDays(v, 1, 60).error },
    showWhen: ["booksMoneyExceptions", "on"],
  },
  {
    key: "booksLocations",
    label: "Locations",
    help: "Question Q18 for Abraham. Empty: one location (today). Write each location on its own line (up to 10), like Monroe and Second storage: the Add forms then ask which location each entry is for, and Reports shows By Location with each one and the combined total. Entries already saved show as Not Chosen.",
    text: { rows: 3, placeholder: "Monroe\nSecond storage", check: (v) => parseLabelList(v, 10).error },
  },
  {
    key: "booksBankFeed",
    label: "Bank Feed",
    help: "Question Q5 for Abraham (costs money). Today statements are uploaded as CSV files (free). Plaid files: Upload a Statement also reads a Plaid transactions file, through the same matcher. A live Plaid connection is not made: Plaid charges per connected account each month and waits for Abraham's yes.",
    choices: [
      { value: "", label: "Statement files only (today)" },
      { value: "plaidFile", label: "Also Plaid transactions files" },
    ],
  },
  {
    key: "booksAccountingSync",
    label: "Accounting Sync",
    help: "Question D1 for Abraham (costs money). Today the books go to the accountant as downloaded files. Choosing a service only shows a preview under Reports of exactly what would be sent, in its own format. Nothing is connected, signed up for or sent; connecting needs a paid subscription (QuickBooks Online from $38 a month, Xero from $27 a month) and Abraham's yes.",
    choices: [
      { value: "", label: "Downloaded files only (today)" },
      { value: "qbo", label: "Preview for QuickBooks Online" },
      { value: "xero", label: "Preview for Xero" },
    ],
  },
  {
    key: "booksRptPay",
    label: "Pay Report",
    help: "Question Y3 for Abraham. Owner only: what was paid to staff and contractors, by person and month, from the entries in the books (contractor payments, and expenses in a payroll, wage or labor category). A report only: it never pays anyone, and time tracking never becomes pay by itself.",
    choices: [
      { value: "", label: "No pay report (today)" },
      { value: "on", label: "Pay by Person, Owner only" },
    ],
  },
  {
    key: "booksRetentionRemove",
    label: "Remove Old Files After Review",
    help: "Question Q14 for Abraham. Works with Keep Books Files for (Years). Remove after review: the Owner may remove one listed file at a time by typing the word remove; the file's content is gone for good, its record (name, date, size, fingerprint) stays in the Activity log. Never by itself. Ask the accountant first.",
    choices: [
      { value: "", label: "Kept for good (today)" },
      { value: "afterReview", label: "The Owner may remove a file after review" },
    ],
  },
  {
    key: "booksTaxIds",
    label: "Tax ID Numbers",
    help: "Question Q13 for Abraham. The business EIN and contractors' numbers from their W-9 forms. Kept here: the Owner can add them on Settings; they are stored encrypted, only the last 4 digits show, and each time the Owner shows a whole number it is in the Activity log.",
    choices: [
      { value: "", label: "Kept with the accountant (today)" },
      { value: "stored", label: "Kept here, encrypted, Owner only" },
    ],
  },
  {
    key: "booksTelecomTwilio",
    label: "Phone and Text Costs From Twilio",
    help: "Question Q11 for Abraham. The Phone and Text Costs report shows the bills typed in as expenses. Also from Twilio: it also reads Twilio's monthly usage report (calls, texts, phone numbers, total). Read only and free: nothing is bought or changed at Twilio.",
    choices: [
      { value: "", label: "Typed-in bills only (today)" },
      { value: "also", label: "Also Twilio's usage report" },
    ],
  },
  {
    key: "booksSupplierCredits",
    label: "Supplier Credits on Bills",
    help: "Question Q15 for Abraham (ask the accountant how it posts). On: each open bill has an Add Credit box; the credit lowers what is still owed on that bill everywhere bills are counted. No money moves and no expense entry is made. Credits already added keep counting if this is turned off.",
    accountant: true,
    choices: [
      { value: "", label: "Recorded by hand as the accountant says (today)" },
      { value: "on", label: "Taken off the bill" },
    ],
  },
  {
    key: "booksUnitValuesWho",
    label: "Who Enters Equipment Values",
    help: "Question Q10 for Abraham. Today a unit's cost and replacement value are entered in Equipment Units when the unit is added. The other choices also show a box under Equipment Value and Repairs (Reports) to enter or correct them as a list, like BH-01: 2500.00, 1800.00. Each change is in the Activity log.",
    choices: [
      { value: "", label: "When a unit is added (today)" },
      { value: "owner", label: "Also the Owner, as a list" },
      { value: "office", label: "Also office staff who can add Books entries, as a list" },
    ],
  },
  {
    key: "booksAlertsEmail",
    label: "Email the Owner's Alerts",
    help: "Question Q17 for Abraham. The Owner's alerts (Alert Amount) are shown on Overview. Daily: also emailed to the Owner's Admin email once a day with the alerts that are new, never on Shabbos or Yom Tov; nothing is sent when nothing is new.",
    choices: [
      { value: "", label: "Shown on Overview only (today)" },
      { value: "daily", label: "Also emailed once a day" },
    ],
  },
  {
    key: "booksQbDiscountLines",
    label: "QuickBooks Discount Lines",
    help: "Question Q12 for Abraham. In the QuickBooks files (Desktop and the Online journal), a booking's offer discount as its own line on its first payment: rentals at the full price and the discount to Discounts Given (rename it under QuickBooks account names as Discounts: your name). The money in the bank does not change. Works only with the accountant's tick.",
    accountant: true,
    choices: [
      { value: "", label: "What was paid, as today" },
      { value: "on", label: "Discount as its own line" },
    ],
  },
  {
    key: "booksDailyReconInvoices",
    label: "Daily Reconciliation Invoices",
    help: "Question D5 for Abraham. The Daily Reconciliation (Money Exceptions switch) compares the books, card payouts and bank deposits (Website-First). The Complete Rental System also adds invoices issued and invoice payments received each day. Read only.",
    choices: [
      { value: "", label: "Books, payouts and bank only (today)" },
      { value: "on", label: "Also invoices issued and invoice payments" },
    ],
  },
  {
    key: "booksSettingsWho",
    label: "Who May Change Sola Rate and Reminders",
    help: "The Sola rate and fee, reminder days and invoice terms on Settings. The opening cash is always Owner only. Question Q19 for Abraham; today stays until he chooses.",
    choices: [
      { value: "", label: "Any Books staff who can add entries (today)" },
      { value: "owner", label: "Owner only" },
    ],
  },
  {
    key: "booksDuplicateDays",
    label: "Duplicate Check Days",
    help: "How many days apart two bills (same vendor and amount) or two invoices (same customer and amount) can be to count as a possible duplicate, in the Duplicate Bill Check and the Books Check. Empty: 7 (today). 1 to 60.",
    text: { rows: 1, placeholder: "7", check: (v) => parseDays(v, 1, 60).error },
  },
  {
    key: "booksDuplicatePayDays",
    label: "Duplicate Payment Days",
    help: "How many days apart two payments (same type, amount and payer or booking) can be to count as a possible duplicate in the Books Check. Empty: 2 (today). 0 (same day only) to 30.",
    text: { rows: 1, placeholder: "2", check: (v) => parseDays(v, 0, 30).error },
  },
  {
    key: "booksUnusualExpense",
    label: "Unusual Expense Rule",
    help: "When the Books Check lists an expense as unusual: over this many times its category's average of the last 12 months, and at least this amount. Empty: 3 times, 100.00 (today).",
    text: { rows: 1, placeholder: "3 times, 100.00", check: (v) => (parseUnusualExpense(v).error) },
  },
  {
    key: "booksGoals",
    label: "Monthly Goals",
    help: "Your goals for each month, one per line: Income = 30000, Bookings = 80, Average Booking = 375, Expenses at Most = 8000. Empty (today): not shown. Reports then shows this month and last month against each goal.",
    text: { rows: 4, placeholder: "Income = 30000\nBookings = 80", check: (v) => parseGoals(v).error },
  },
  {
    key: "booksMilestones",
    label: "Payment Milestones",
    help: "Whether an issued invoice can have a schedule of dates and amounts (for example a deposit, then the rest by the event), shown in Admin only. Payments fill the dates in order; a late one shows in Overview reminders. The customer's invoice is unchanged and nothing is charged.",
    choices: [
      { value: "", label: "One due date per invoice (today)" },
      { value: "on", label: "Milestones on an invoice" },
    ],
  },
  {
    key: "booksReceiptText",
    label: "Receipt Text Suggestion",
    help: "Whether Expenses has a box to paste the text of a receipt (from an emailed receipt, a PDF or the phone's copy text from a photo). The store, date, total and sales tax it finds are filled into Record an Expense for you to check and save. Nothing is saved until you press Save Entry; no paid service reads pictures.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Paste receipt text box on Expenses" },
    ],
  },
  {
    key: "booksReportEmails",
    label: "Scheduled Report Emails",
    help: "Reports emailed to the Owner's Admin email as Excel files. Empty: none (today). One per line, the report name, a comma, then weekly or monthly, like pnl, monthly. Weekly covers last week and monthly last month; each goes once, never on Shabbos or Yom Tov. Names: ledger, pnl, balance-sheet, cashflow, by-item, by-channel, expenses, aging, sales-tax, equipment, 1099, mileage, payments-received, by-method, tax-exempt, by-category, refunds, to-collect, payouts, discounts.",
    text: { rows: 3, placeholder: "pnl, monthly\nsales-tax, weekly", check: (v) => parseReportEmails(v).error },
  },
  {
    key: "booksProfitBy",
    label: "Profit By",
    help: "Whether Reports has a Profit By card: money in less refunds, before sales tax and tips, against the costs entered with each booking number, grouped by customer, channel, who placed the booking, offer, season or item category. A booking with several categories counts under the one with the most list price. It is a report and changes nothing.",
    choices: [
      { value: "", label: "Not shown (today)" },
      { value: "on", label: "Profit By card on Reports" },
    ],
  },
  {
    key: "booksChargebackEvidence",
    label: "Chargeback Proof Checklist",
    help: "The proofs listed on each chargeback case. Empty: today's six (signed rental agreement, delivery record, photos, messages, payment receipt, cancellation and refund terms). One per line to use your own list; a line with the same words as one of the six keeps its ticks.",
    text: { rows: 6, placeholder: "Signed Rental Agreement\nDelivery Record (Time, Address, Who Signed)", check: (v) => parseLabelList(v).error },
    showWhen: ["booksChargebackCases", "on"],
  },
  {
    key: "booksEquipmentConditions",
    label: "Equipment Conditions",
    help: "The condition choices on each equipment purchase. Empty: today's five (New, Good, Fair, Needs Repair, Out of Service). One per line to use your own list; a condition already saved on an item stays until you change it.",
    text: { rows: 5, placeholder: "New\nGood\nFair\nNeeds Repair\nOut of Service", check: (v) => parseLabelList(v).error },
    showWhen: ["booksEquipmentDetails", "on"],
  },
  {
    key: "booksChargebackRemindDays",
    label: "Chargeback Reminder Days",
    help: "How many days before a chargeback's proof deadline its reminder shows on Overview. Empty: 7 (today). 1 to 60.",
    text: { rows: 1, placeholder: "7", check: (v) => parseDays(v, 1, 60).error },
    showWhen: ["booksChargebackCases", "on"],
  },
  {
    key: "booksExemptRemindDays",
    label: "Exempt Certificate Look-Ahead Days",
    help: "How many days ahead Overview looks for tax-exempt bookings with a missing or old certificate. Empty: 30 (today). 1 to 120.",
    text: { rows: 1, placeholder: "30", check: (v) => parseDays(v, 1, 120).error },
  },
  {
    key: "booksRenewRemindDays",
    label: "Policy and Permit Reminder Days",
    help: "How many days before an insurance policy or permit ends its reminder shows on Overview. Empty: 30 (today). 1 to 180.",
    text: { rows: 1, placeholder: "30", check: (v) => parseDays(v, 1, 180).error },
    showWhen: ["booksRecords", "on"],
  },
  {
    key: "booksYearCloseExtra",
    label: "Year-End Extra Steps",
    help: "Your own steps added to the Close the Year checklist on Settings, one per line (up to 10), after the five steps that always stay. Every step must be ticked before the year closes. Empty: only the five (today).",
    text: { rows: 4, placeholder: "Accountant has the year's reports\nInventory counted", check: (v) => parseLabelList(v, 10).error },
  },
  {
    key: "booksSimpleMode",
    label: "Bookkeeping View",
    help: "Which Bookkeeping tabs show in the menu. Nothing in the books changes either way.",
    choices: [
      { value: "", label: "Full: every tab (decided, Nov 8)", note: "Abraham's decision: 15 tabs in 5 groups." },
      { value: "simple", label: "Simple: money in and out only", note: "Overview, Income, Payments, Expenses, Reports, All Entries and Settings." },
    ],
  },
  {
    key: "booksInvoiceStreet",
    label: "Street Address Line on Invoices",
    help: "Empty (decided, Nov 30): no street address on invoices and receipts. Or type the line to show under the tagline, like 1 Main Street, Monroe, NY 10950.",
    text: { rows: 1, placeholder: "1 Main Street, Monroe, NY 10950", check: (v) => (v.trim().length <= 80 && !/[<>]/.test(v) ? null : "Up to 80 letters, no < or >.") },
  },
  {
    key: "booksInvoiceTermsLine",
    label: "Terms Line on Invoices",
    help: "No terms line (decided, until the terms page is live). Show: Rental terms: hupupattractions.com/terms at the bottom (draft words: shown only once Abraham approves them).",
    choices: [
      { value: "", label: "No terms line (decided)" },
      { value: "show", label: "Show the terms line", note: "Draft words until approved." },
    ],
  },
  {
    key: "booksInvoiceFooter",
    label: "Footer on Invoices",
    help: "Empty (decided): no footer. Or type a short line for the bottom of every invoice and receipt, like Thank you for your business.",
    text: { rows: 2, placeholder: "Thank you for your business.", check: (v) => (v.trim().length <= 200 && !/[<>]/.test(v) ? null : "Up to 200 letters, no < or >.") },
  },
  {
    key: "booksTrackDeposits",
    label: "Track Cash and Checks Until Deposited",
    help: "Empty: off (today). Write the first day to track, like 2027-01-01: cash and checks received from that day show as Not Deposited until you record the bank deposit under Money In, Payments; Overview shows what is not deposited yet, and the bank matcher matches the deposit's total.",
    text: { rows: 1, placeholder: "2027-01-01", check: (v) => (!v.trim() || (/^\d{4}-\d{2}-\d{2}$/.test(v.trim()) && !Number.isNaN(Date.parse(`${v.trim()}T12:00:00Z`))) ? null : "Write the date like 2027-01-01.") },
  },
  {
    key: "booksReceiptOver",
    label: "Ask for a Receipt Over",
    help: "Empty: off (today). An amount, like 75.00: expenses above it with no receipt file are listed on Overview under Missing Receipts.",
    text: { rows: 1, placeholder: "75.00", check: (v) => (!v.trim() || /^\s*\$?\d{1,7}(?:\.\d{1,2})?\s*$/.test(v) ? null : "Write the amount like 75.00.") },
  },
];

function prefixesOk(v: string): boolean {
  const seen: Record<string, string> = { invoice: "INV", quote: "Q", "credit note": "CN" };
  for (const line of v.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^([A-Za-z ]{4,12}):\s*([A-Za-z]{1,6})$/.exec(line);
    if (!m || !(m[1].trim().toLowerCase() in seen)) return false;
    seen[m[1].trim().toLowerCase()] = m[2].toUpperCase();
  }
  return new Set(Object.values(seen)).size === 3;
}

const QB_NAMES = ["bank account", "rentals", "delivery", "services", "tips", "deposits", "cancellation fees", "refunds", "processor fees", "staff", "sales tax", "uncategorized expense"];
function qbAccountsOk(v: string): boolean {
  for (const line of v.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^([^:]{1,40}):\s*(.{1,60})$/.exec(line);
    if (!m || !QB_NAMES.includes(m[1].trim().toLowerCase()) || !m[2].trim() || /[\t:]/.test(m[2])) return false;
  }
  return true;
}

function parseCountyRatesText(v: string): boolean {
  for (const line of v.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^([A-Za-z][A-Za-z .'-]{1,29})\s*:\s*(\d{1,2}(?:\.\d{1,4})?)\s*(?::\s*([A-Za-z0-9 -]{0,20}))?$/.exec(line);
    if (!m || Number(m[2]) > 20) return false;
  }
  return true;
}

const ACCOUNTANT_KEY = "booksOptionsAccountantOk";

/** The keys the accountant said OK for (Owner's tick). */
export function accountantOkKeys(st: Record<string, unknown> | null | undefined): Set<string> {
  return new Set(String(st?.[ACCOUNTANT_KEY] ?? "").split(",").map((k) => k.trim()).filter(Boolean));
}

/** The choice in use: today's ("") unless a known choice is saved (and, where needed, the accountant's OK is ticked). */
export function booksOption(st: Record<string, unknown> | null | undefined, key: BooksOptionKey): string {
  const o = BOOKS_OPTIONS.find((x) => x.key === key);
  const raw = String(st?.[key] ?? "").trim();
  if (!o) return "";
  if (o.text) return o.text.check(raw) ? "" : raw;
  if (!o.choices?.some((c) => c.value === raw)) return "";
  if (raw && o.accountant && !accountantOkKeys(st).has(key)) return "";
  return raw;
}

export async function booksOptionNow(key: BooksOptionKey): Promise<string> {
  const { getSettings } = await import("@/lib/settings");
  return booksOption((await getSettings()) as unknown as Record<string, unknown>, key);
}

/** The options as the form shows them (without the check functions, which can't go to the browser). */
export function optionsForForm() {
  return BOOKS_OPTIONS.map(({ text, ...o }) => ({ ...o, ...(text ? { text: { rows: text.rows, placeholder: text.placeholder } } : {}) }));
}
export type FormOption = ReturnType<typeof optionsForForm>[number];

/** BK-04: the name chosen for a card payment by phone ("" = as today). */
export const PHONE_CARD_WORDS: Record<string, string> = { cardByPhone: "Card by phone", cardPhone: "Card (phone)", solaPhonePay: "Sola PhonePay" };
export const phoneCardWord = (v: string, custom = ""): string => (v === "custom" ? custom.trim() : PHONE_CARD_WORDS[v] ?? "");
/** BK-04: the name in force ("" = as today). */
export async function phoneCardWordNow(): Promise<string> {
  return phoneCardWord(await booksOptionNow("booksPhoneCardWord"), await booksOptionNow("booksPhoneCardCustom"));
}

/** BK-05: the Owner's own entry types ("Bank interest: in"); null when the text is not right. */
export function parseExtraKinds(raw: string): { name: string; dir: "in" | "out" }[] | null {
  const lines = String(raw ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 10) return null;
  const out: { name: string; dir: "in" | "out" }[] = [];
  for (const l of lines) {
    const m = /^([A-Za-z][A-Za-z ']{0,39}?)\s*:\s*(in|out)$/i.exec(l);
    if (!m) return null;
    if (out.some((k) => k.name.toLowerCase() === m[1].trim().toLowerCase())) return null;
    out.push({ name: m[1].trim(), dir: m[2].toLowerCase() as "in" | "out" });
  }
  return out;
}
/** BK-05: the Owner's own types in force (none unless "The Owner may add types"). */
export async function extraKindsNow(): Promise<{ name: string; dir: "in" | "out" }[]> {
  if ((await booksOptionNow("booksEntryKinds")) !== "ownerAdd") return [];
  return parseExtraKinds(await booksOptionNow("booksExtraKinds")) ?? [];
}
/** BK-05: an Add form type: a books type as is, or "extra:Name" booked as Income or Expense with the name as category. */
export async function resolveEntryKind(kind: string, category: string | null): Promise<{ kind: string; category: string | null }> {
  if (!kind.startsWith("extra:")) return { kind, category };
  const k = (await extraKindsNow()).find((x) => x.name === kind.slice(6));
  if (!k) return { kind: "", category };
  return { kind: k.dir === "in" ? "income" : "expense", category: k.name };
}

/** BK-06: whether a money-in line is bank interest or owner money (the Owner's categories, else the built-in words). */
export function isInterestOrOwnerMoney(category: string | null | undefined, own: string): boolean {
  const c = String(category ?? "").trim().toLowerCase();
  if (!c) return false;
  const list = own.split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter(Boolean);
  if (list.length) return list.includes(c);
  return /interest|owner\s*(money|investment|contribution|loan|capital)/.test(c);
}
export const INTEREST_OWNER_LINE = "Bank Interest and Owner Money";

/** BK-08: the stored category of money paid above the total (never changes) and the name shown for it. */
export const OVERPAYMENT_CATEGORY = "Overpayment (refund due)";
export function overpaymentName(choice: string, custom: string): string {
  if (choice === "credit") return "Customer credit balance";
  if (choice === "custom" && custom.trim()) return custom.trim();
  return OVERPAYMENT_CATEGORY;
}
export async function overpaymentNameNow(): Promise<string> {
  return overpaymentName(await booksOptionNow("booksOverpaymentName"), await booksOptionNow("booksOverpaymentCustom"));
}
