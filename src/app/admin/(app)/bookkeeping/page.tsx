import ConfirmSubmit from "@/components/ConfirmSubmit";
import ReceiptTextBox from "./ReceiptTextBox";
import { shownPhrase } from "@/lib/switch-phrase";
import Link from "next/link";
import DualDate from "@/components/DualDate";
import NotActive from "@/components/NotActive";
import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { isValidISO, todayISO } from "@/lib/dates";
import { isDbId } from "@/lib/db-id";
import { getSettings } from "@/lib/settings";
import { BOOKS_READ_ONLY, KIND_LABEL, canUseBooks, canWriteBooks, invoiceSender, maskAccountNumbers, openBills, openInvoices, reminders, requireBooks, salesTaxPeriods, type EntryKind } from "@/lib/books";
import {
  BOOK_REPORTS,
  BOOK_REPORT_LABEL,
  balanceSheet,
  cashFlow,
  datePresets,
  periodKey,
  depreciation,
  entriesBetween,
  expensesByCategory,
  incomeByChannel,
  incomeByItem,
  paymentsByMethod,
  mileageSummary,
  payablesAging,
  people1099,
  pnl,
  processorView,
  receivablesAging,
  salesTaxSummary,
  categoryShown,
  loadPhoneCardWord,
} from "@/lib/books-reports";
import * as A from "./actions";
import * as N from "./new-plan-cards";
import * as G from "./gl-actions";
import * as I from "./invoice-actions";
import { KIND_NAME, listDocs, type DocKind } from "@/lib/invoices";
import GeneralLedger from "./Ledger";
import { titleCase } from "@/lib/title-case";
import { Card, CategorySelect, Field, FileInput, Grid, MethodSelect, Save, Stat, Steps, Table, money, ownMethodOptions, recordMethodsOff } from "./ui";

export const metadata = { title: "Bookkeeping | Hup Up Attractions" };
import { BOOK_TABS, bookTabLabel } from "@/lib/bookkeeping-tabs";
import { bookKindName } from "@/lib/bookkeeping-tab-names";
import { orderNumber } from "@/lib/orders";
import { agingBuckets, agingDays, bankMatchDays, fiscalStart, law1099Cents, salesTaxFrequency, threshold1099For } from "@/lib/books-settings";
import BooksNumbersForm from "./BooksNumbersForm";
import BooksOptionsForm from "./BooksOptionsForm";
import CustomReportsEditor from "../reports/CustomReportsEditor";
import { saveCustomBookReportsAction, undoCustomBookReportsAction } from "./custom-report-actions";
import { orderPath } from "@/lib/order-path";
import Segmented from "@/components/Segmented";
import CardStatuses from "./CardStatuses";
import OrderTotalsCheck from "./OrderTotalsCheck";

export const dynamic = "force-dynamic";

const TABS = BOOK_TABS;

type SP = { taxid?: string; vtpl?: string; vname?: string; vto?: string; pdim?: string; expcat?: string; asOf?: string; account?: string; tab?: string; from?: string; to?: string; group?: string; msg?: string; err?: string; year?: string };

const methodName = (m: string) => (m === "zelle" ? "Zelle" : m === "sola_phonepay" ? "Sola (phone)" : m[0].toUpperCase() + m.slice(1));
const accountName = (a: string) => (a === "bank" ? "Bank account" : a === "card" ? "Credit card" : a);
const agingName = (b: string) => (b === "current" ? "Not due yet" : `${b} days late`);

/** Bookkeeping (Abraham T): Owner only. */
export default async function BookkeepingPage({ searchParams }: { searchParams: Promise<SP> }) {
  // Payments decision Y48 (Off to start = Books only, today): a Secretary sending invoices sees the Invoices page only
  const staff = (await invoiceSender()) ?? (await requireBooks());
  const books = await canUseBooks(staff);
  await (await import("@/lib/customer-words")).loadWords(); // the tab names in the Owner's words (Settings > Wording)
  await loadPhoneCardWord(); // BK-04 and BK-08: the Owner's names for card payments by phone and overpayments
  const sp = await searchParams;
  const tab = !books ? "invoices" : TABS.some(([k]) => k === sp.tab) ? sp.tab! : "overview";
  // Decided item B1 alternative: the simple view shows only the money in and out tabs (the others still open by link)
  const simple = (await (await import("@/lib/books-options")).booksOptionNow("booksSimpleMode")) === "simple";
  const { SIMPLE_BOOK_TABS } = await import("@/lib/bookkeeping-tabs");
  const today = todayISO();
  // Deep check 03:00 T24: an impossible date (2026-02-31), a huge account id or a wild year in the link is ignored (it gave a 500)
  const from = isValidISO(sp.from ?? "") ? sp.from! : `${today.slice(0, 4)}-01-01`;
  const to = isValidISO(sp.to ?? "") ? sp.to! : today;
  const yearOf = (v?: string) => (/^\d{4}$/.test(v ?? "") && Number(v) >= 2000 && Number(v) <= 2100 ? Number(v) : Number(today.slice(0, 4)));
  const accountId = isDbId(Number(sp.account)) ? Number(sp.account) : undefined;
  const settings = await getSettings();
  const categories = (await db.select().from(schema.bookCategories).orderBy(asc(schema.bookCategories.sortOrder), asc(schema.bookCategories.name)));
  const activeCats = categories.filter((c) => c.active).map((c) => c.name);

  return (
    <div className="w-full" data-bookkeeping>
      <h1 className="mb-1 text-2xl font-black sm:text-3xl" data-book-title>{(await import("@/lib/bookkeeping-tab-names")).bookTabNames()[tab] ?? bookTabLabel(tab)}</h1>
      <p className="mb-4 text-muted">Owner only. Nothing here is ever deleted: a mistake is fixed with a correction entry (the Fix a mistake column), and closed months can be locked. Every amount is in dollars; type it like 125.50, without the $ sign.</p>
      {/* On big screens the side menu lists every Bookkeeping page; this row shows only on phones */}
      {books && <nav className="mb-5 flex flex-wrap gap-2 lg:hidden" aria-label="Bookkeeping sections">
        {TABS.filter(([k]) => !simple || SIMPLE_BOOK_TABS.includes(k) || k === tab).map(([k, label]) => (
          <Link key={k} href={`/admin/bookkeeping?tab=${k}`} className={`pill rounded-full text-sm font-bold ${k === tab ? "bg-navy text-white" : "bg-white text-navy ring-1 ring-line hover:bg-bg"}`}>
            {label}
          </Link>
        ))}
      </nav>}
      {books && !(await canWriteBooks(staff)) && <p className="mb-4 rounded-xl bg-bg px-4 py-3 text-sm font-semibold text-navy" data-books-read-only>Read only: you can see the books. {BOOKS_READ_ONLY}</p>}
      {sp.msg && <p className="mb-4 rounded-xl bg-[#E3F8EF] px-4 py-3 text-sm font-semibold text-[#13895C]" role="status">{sp.msg}</p>}
      {sp.err && <p className="mb-4 rounded-xl bg-[#FFE6E4] px-4 py-3 text-sm font-semibold text-[#C83A2F]" role="alert">{sp.err}</p>}
      {tab === "overview" && <Overview today={today} days={Number(settings.bookReminderDays) || 7} />}
      {tab === "overview" && <MoneyDashboard today={today} />}
      {tab === "overview" && <MoneyExceptions today={today} />}
      {tab === "overview" && staff.role === "owner" && <ReopenedNotice />}
      {tab === "overview" && <BooksCheck today={today} />}
      {tab === "overview" && <N.ContractsEnding today={today} />}
      {tab === "overview" && <BooksAlerts today={today} />}
      {tab === "overview" && <OrderTotalsCheck />}
      {tab === "overview" && <NotDeposited />}
      {tab === "overview" && <ToCollect />}
      {tab === "overview" && <BalancesDueThisWeek />}
      {tab === "overview" && <MissingReceipts />}
      {tab === "income" && <Income cats={activeCats} />}
      {tab === "payments" && <PaymentsTab from={from} to={to} group={(["day", "week", "month", "year"].includes(sp.group ?? "") ? sp.group : "day") as "day"} />}
      {tab === "invoices" && <Invoices today={today} />}
      {tab === "invoices" && <N.QuotesExpiring today={today} />}
      {tab === "expenses" && <Expenses cats={activeCats} />}
      {tab === "bills" && <Bills cats={activeCats} today={today} />}
      {tab === "refunds" && <RefundsTab from={from} to={to} />}
      {tab === "processor" && <Processor from={from} to={to} pct={settings.solaFeePercent} fixed={settings.solaFeeCents} />}
      {tab === "processor" && <CardStatuses from={from} to={to} />}
      {tab === "processor" && <CardVsBank from={from} to={to} />}
      {tab === "stripe" && <StripeFees from={from} to={to} />}
      {tab === "bank" && <Bank cats={activeCats} />}
      {tab === "bank" && <Reconcile sp={sp as Record<string, string | undefined>} />}
      {tab === "tax" && <Tax year={yearOf(sp.year)} />}
      {tab === "equipment" && <Equipment year={Number(today.slice(0, 4))} />}
      {tab === "equipment" && <Supplies />}
      {tab === "people" && <People year={yearOf(sp.year)} />}
      {tab === "mileage" && <Mileage from={from} to={to} />}
      {tab === "reports" && <Reports from={from} to={to} group={(["month", "quarter", "year"].includes(sp.group ?? "") ? sp.group : "month") as "month"} />}
      {tab === "reports" && <MissingOrders sp={sp as Record<string, string | undefined>} />}
      {tab === "reports" && <DepositsHeld from={from} to={to} />}
      {tab === "reports" && <CustomerGroups from={from} to={to} />}
      {tab === "reports" && <SeasonIncome from={from} to={to} />}
      {tab === "reports" && <ProfitBy from={from} to={to} dim={sp.pdim} />}
      {tab === "reports" && <Scorecard today={today} />}
      {tab === "reports" && <Planning today={today} month={/^\d{4}-\d{2}$/.test((sp as Record<string, string | undefined>).budgetMonth ?? "") ? (sp as Record<string, string>).budgetMonth : today.slice(0, 7)} />}
      {tab === "reports" && <UnitValues />}
      {tab === "reports" && <BusinessReports from={from} to={to} />}
      {tab === "reports" && <MoreReports from={from} to={to} today={today} />}
      {tab === "reports" && <N.GiftCards to={to} />}
      {tab === "reports" && <N.TipSplit from={from} to={to} />}
      {tab === "reports" && <N.StaffPayReports from={from} to={to} />}
      {tab === "reports" && <N.InventoryDownload />}
      {tab === "reports" && <N.AccountingExtrasDownloads from={from} to={to} />}
      {tab === "ledger" && <Ledger from={from} to={to} expcat={sp.expcat} />}
      {tab === "gl" && <GeneralLedger asOf={isValidISO(sp.asOf ?? "") ? sp.asOf! : today} accountId={accountId} from={from} to={to} owner={staff.role === "owner"} />}
      {tab === "settings" && <TaxIds show={sp.taxid} />}
      {tab === "settings" && <SettingsTab categories={categories} pct={settings.solaFeePercent} fixed={settings.solaFeeCents} days={settings.bookReminderDays} openingCash={settings.bookOpeningCashCents} openingDate={settings.bookOpeningDate} termsDays={String(settings.invoiceTermsDays ?? "0")} />}
      {tab === "settings" && <RefundSwitches />}
      {tab === "settings" && <PaidServices />}
      {tab === "settings" && <N.ServiceCosts today={today} />}
      {tab === "settings" && <N.TimeClock from={from} to={to} />}
      {tab === "settings" && <N.DocumentWords />}
      {tab === "settings" && <N.VendorContracts />}
      {tab === "settings" && <N.VendorTemplates use={sp.vtpl} vendor={sp.vname} to={sp.vto} today={today} />}
      {tab === "settings" && <BookkeeperRole />}
      {tab === "settings" && <BooksSetup today={today} />}
      {tab === "settings" && <BooksRecords />}
      {tab === "settings" && staff.role === "owner" && <DisasterExport />}
      {tab === "settings" && staff.role === "owner" && <RetentionReview today={today} />}
      {tab === "settings" && <CloseChecklist month={(sp as Record<string, string | undefined>).closeMonth} />}
      {tab === "settings" && <CancelledInvoice />}
    </div>
  );
}

async function RangeForm({ tab, from, to, extra, group }: { tab: string; from: string; to: string; extra?: React.ReactNode; group?: string }) {
  const start = await fiscalStart(); // Books audit Dec 2, 2026: quarter and year presets follow the fiscal year start
  // Books deep check B-40: the extra choices (the NY tax period follows the filing frequency)
  const { morePresets } = await import("@/lib/books-reports");
  const { booksSettings, salesTaxFrequency } = await import("@/lib/books-settings");
  const freq = salesTaxFrequency(await booksSettings());
  return (
    <>
    <p className="mb-1 text-sm font-semibold text-muted">Pick a period, or choose your own dates below and press Show these dates.</p>
    <div className="mb-2 flex flex-wrap gap-2" data-date-presets>
      {[...datePresets(todayISO(), start), ...morePresets(todayISO(), start, freq)].map((p) => (
        <Link key={p.key} href={`/admin/bookkeeping?tab=${tab}&from=${p.from}&to=${p.to}${group ? `&group=${group}` : ""}`} className={`pill rounded-full text-sm font-semibold ring-1 ring-line ${p.from === from && p.to === to ? "bg-navy text-white" : "bg-white text-navy hover:bg-bg"}`}>
          {p.label}
        </Link>
      ))}
    </div>
    <form className="mb-4 flex flex-wrap items-end gap-3" method="get">
      <input type="hidden" name="tab" value={tab} />
      <Field label="From (First Day)"><input type="date" name="from" defaultValue={from} className="input" /></Field>
      <Field label="To (Last Day)"><input type="date" name="to" defaultValue={to} className="input" /></Field>
      {extra}
      <button className="btn-dark">Show These Dates</button>
    </form>
    </>
  );
}

async function Overview({ today, days }: { today: string; days: number }) {
  // Books audit Dec 2, 2026: "this year" is the fiscal year so far (January start = as before)
  const start = await fiscalStart();
  const yearFrom = datePresets(today, start).find((x) => x.key === "ytd")!.from;
  const year = periodKey(today, "year", start);
  const startName = new Date(Date.UTC(2000, start - 1, 1)).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  const entries = await entriesBetween(yearFrom, today);
  const [p] = pnl(entries, "year");
  const month = pnl(entries.filter((e) => e.entryDate.startsWith(today.slice(0, 7))), "month")[0];
  const due = await reminders(days, today);
  const ar = (await openInvoices()).reduce((s, i) => s + Math.max(0, i.balanceCents), 0);
  const ap = (await openBills()).reduce((s, b) => s + Math.max(0, b.balanceCents), 0);
  return (
    <>
      <SolaRateWarning />
      <Steps steps={["Check the numbers for this year at a glance.", "Look at Reminders: anything red is overdue and should be paid or followed up today.", "Use the side menu to record money in (Income, Invoices) or money out (Expenses, Bills I owe).", "At the end of each month, upload the bank statement under Bank & card so everything matches."]} />
      <Card title={`${year} so far`} note={`From ${startName} 1 until today. Income is shown before sales tax.`}>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
          <Stat label="Income" value={money(p?.totalIncome ?? 0)} note="before sales tax" />
          <Stat label="Expenses" value={money(p?.totalExpenses ?? 0)} />
          <Stat label="Net Profit" value={money(p?.net ?? 0)} />
          <Stat label="This Month's Profit" value={money(month?.net ?? 0)} />
          <Stat label="Customers Owe" value={money(ar)} note="open invoices" />
          <Stat label="We Owe" value={money(ap)} note="open bills to pay" />
        </div>
      </Card>
      <Card title="Reminders" note={`Bills, sales tax and estimated tax due in the next ${days} days, overdue items, and recurring expenses. Shown here and on this page only (no texts or emails are sent).`}>
        <Table
          head={["Due Date", "What It Is", "Amount", "Status"]}
          empty="Nothing due soon."
          rows={due.map((r) => [r.due, r.label, r.cents ? money(r.cents) : "", r.overdue ? <b className="text-[#C83A2F]">Overdue</b> : "Due soon"])}
        />
      </Card>
    </>
  );
}

async function EntryForm({ tab, kinds, cats, children, id }: { tab: string; kinds: EntryKind[]; cats: string[]; children?: React.ReactNode; id?: string }) {
  // BK-05: the Owner's own types (when allowed) that go this way
  const dir = kinds.some((k) => (["income", "deposit", "cancellation_fee"] as string[]).includes(k)) ? "in" : "out";
  const extra = (await (await import("@/lib/books-options")).extraKindsNow()).filter((k) => k.dir === dir);
  const locations = await (await import("@/lib/books-locations")).locationsNow(); // Q18: empty = one location (today)
  return (
    <form action={A.addEntryAction} className="space-y-3" id={id}>
      <input type="hidden" name="tab" value={tab} />
      <Grid>
        <Field label="Type" hint="What kind of money this is.">
          <select aria-label="Kind" name="kind" className="input" defaultValue={kinds[0]}>
            {kinds.map((k) => <option key={k} value={k}>{bookKindName(k)}</option>)}
            {extra.map((k) => <option key={k.name} value={`extra:${k.name}`}>{k.name}</option>)}
          </select>
        </Field>
        <Field label="Date" hint="The day the money was paid or received."><input type="date" name="date" defaultValue={todayISO()} className="input" required /></Field>
        <Field label="Amount ($)" hint="The full amount, for example 125.50."><input name="amount" inputMode="decimal" placeholder="0.00" className="input" required /></Field>
        <Field label="Payment Method" hint="Cash, check, Zelle, card and so on."><MethodSelect /></Field>
        <Field label="Check Number" hint="Only for a check. Leave empty otherwise."><input name="checkNo" className="input" /></Field>
        <Field label={tab === "income" ? "From (Customer, School)" : "Vendor"} hint={tab === "income" ? "Who paid: the customer, school or company name." : "Who was paid: the store or company name."}><input name="party" className="input" /></Field>
        <Field label="Category" hint="Groups the money for reports and taxes."><CategorySelect categories={cats} /></Field>
        <Field label="Booking Number (If Any)" hint="The booking number from the order, for example 1234. Leave empty if none."><input name="orderId" inputMode="numeric" className="input" /></Field>
        {children}
        {locations.length > 0 && (
          <Field label="Location" hint="Which location this money is for (Books Options, Locations).">
            <select aria-label="Location" name="location" className="input" defaultValue="">
              <option value="">Choose</option>
              {locations.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </Field>
        )}
        <Field label="Notes" wide hint="Anything that helps later. Never type a card number."><input name="notes" className="input" placeholder="Never type a card number" /></Field>
        <Field label="Receipt (Photo or PDF, Optional)" wide hint="Take a picture of the receipt or attach the PDF."><FileInput expense /></Field>
      </Grid>
      <Save label="Save Entry" />
    </form>
  );
}

async function recent(kinds: string[], limit = 30) {
  const all = await db.select().from(schema.bookEntries).orderBy(desc(schema.bookEntries.id)).limit(400);
  return all.filter((e) => kinds.includes(e.kind)).slice(0, limit);
}

/**
 * Books deep check B-22 (Dec 3, 2026): with "Corrections May Use the Original Date" on (Off to start), the Fix box asks
 * which date; each choice says whose sales tax it changes. Off: always today (as before).
 */
async function correctionChoice() {
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const { booksOption } = await import("@/lib/books-options");
  if (booksOption(st, "booksCorrectionDate") !== "choose") return null;
  const { taxPeriodOf } = await import("@/lib/books");
  const freq = salesTaxFrequency(st);
  return { today: todayISO(), period: (d: string) => taxPeriodOf(d, freq) };
}

function EntryRows({ entries, tab, correction, status }: { entries: (typeof schema.bookEntries.$inferSelect)[]; tab: string; correction?: { today: string; period: (d: string) => string } | null; status?: Map<number, string> | null }) {
  return (
    <Table
      head={["Entry Number", "Date", ...(status ? ["Status"] : []), "Type and Category", "Paid by or Paid To", "How Paid", "Amount", "Breakdown", "Booking", "Receipt", "Fix a Mistake"]}
      empty="No entries yet."
      minWidth={980}
      rows={entries.map((e) => [
        e.id,
        e.entryDate,
        ...(status ? [<span key="s" className="text-xs" data-entry-status>{status.get(e.id) ?? "Posted"}<span className="block text-muted" data-posting-date>Recorded {e.createdAt.toLocaleDateString("en-CA", { timeZone: "America/New_York" })}</span></span>] : []),
        <>{bookKindName(e.kind)}{e.category ? <span className="text-muted"> · {categoryShown(e.category)}</span> : null}{e.source === "auto" ? <span className="ml-1 rounded bg-bg px-1 text-xs" title="Recorded automatically from a paid booking">automatic</span> : null}</>,
        e.party || e.personName || "—",
        <>{e.method ? methodName(e.method) : "—"}{e.checkNo ? `, check number ${e.checkNo}` : ""}</>,
        <b>{money(e.amountCents)}</b>,
        e.rentalCents || e.deliveryCents || e.taxCents || e.tipCents || e.servicesCents ? <span className="text-xs text-muted">rental {money(e.rentalCents)} · delivery {money(e.deliveryCents)}{e.servicesCents ? ` · services ${money(e.servicesCents)}` : ""} · tax {money(e.taxCents)} · tip {money(e.tipCents)}</span> : "",
        e.orderId ? <Link className="text-navy underline" href={orderPath(e.orderId)}>Booking Number {1000 + Number(e.orderId)}</Link> : "—",
        e.fileId ? <a className="text-navy underline" href={`/admin/bookkeeping/files/${e.fileId}`} target="_blank">View</a> : "—",
        e.correctsId ? <span className="text-xs text-muted">This fixes entry number {e.correctsId}</span> : (
          <form action={A.reverseEntryAction} className="flex gap-1">
            <input type="hidden" name="id" value={e.id} />
            <input type="hidden" name="tab" value={tab} />
            <input name="reason" placeholder="Reason for the fix" aria-label="Reason for the fix" className="input w-36 py-1 text-xs" />
            {correction && (
              <select name="when" aria-label="Date of the correction" className="input w-44 py-1 text-xs" defaultValue="today" data-correction-date>
                <option value="today">{`Today: changes the sales tax of ${correction.period(correction.today)}`}</option>
                {e.entryDate !== correction.today && <option value="original">{`${e.entryDate}: changes the sales tax of ${correction.period(e.entryDate)}`}</option>}
              </select>
            )}
            <ConfirmSubmit message="Add a correction for this entry? The original entry is kept." className="text-xs font-bold text-[#C83A2F]">Fix</ConfirmSubmit>
          </form>
        ),
      ])}
    />
  );
}

async function Income({ cats }: { cats: string[] }) {
  return (
    <>
      <Steps steps={["Paid bookings from the phone line and New booking are saved here by themselves. Do not enter them again.", "For cash, a check, Zelle or another payment, fill in Record a payment and press Save entry.", "If the amount includes sales tax, delivery or a tip, type those parts too, so the reports split it correctly.", "Made a mistake? Find the entry in the list below, type the reason and press Fix."]} />
      <Card title="Record a Payment" note="Paid bookings (phone line and staff New booking) are recorded automatically and split into rental, delivery, sales tax and tip. Use this for cash, checks, Zelle and other payments, deposits, refunds and cancellation fees.">
        <EntryForm tab="income" kinds={["income", "deposit", "refund", "cancellation_fee"]} cats={["Bookings", "Invoices", ...cats]}>
          <Field label="Sales Tax Included ($)" hint="The part of the amount that is sales tax."><input name="tax" inputMode="decimal" className="input" placeholder="0.00" /></Field>
          <Field label="Delivery Fee Included ($)" hint="The part of the amount that is the delivery fee."><input name="delivery" inputMode="decimal" className="input" placeholder="0.00" /></Field>
          <Field label="Tip ($)" hint="Any tip included in the amount."><input name="tip" inputMode="decimal" className="input" placeholder="0.00" /></Field>
          <Field label="Tax Exempt Sale" hint="Check this for a school or organization with a tax exempt certificate."><input type="checkbox" name="taxExempt" className="h-5 w-5" /></Field>
        </EntryForm>
      </Card>
      <Card title="Recent Income, Deposits, Refunds and Cancellation Fees">
        <EntryRows entries={await recent(["income", "deposit", "refund", "cancellation_fee"])} tab="income" correction={await correctionChoice()} />
      </Card>
    </>
  );
}

async function Invoices({ today }: { today: string }) {
  const settings = await getSettings(); // the Owner's default payment terms (Books audit Dec 2, 2026)
  const quoteDays = (await (await import("@/lib/books-options")).booksOptionNow("booksQuoteValidDays")).trim(); // A420: empty = today
  const own = await ownMethodOptions(); // item 59 follow-up: the Owner's own payment methods (none set = none)
  // an invoice made from a booking takes what "Record a payment" on the order page takes: a record method the Owner
  // turned off there is not offered (nothing set = all offered, as before)
  const recordOff = await recordMethodsOff();
  // Website-First p7 (Admin switch offlineReferenceRequired, "never" = today): the check number box takes any reference
  const refAsked = (await import("@/lib/offline-payments")).referenceRule(settings as unknown as Record<string, unknown>) !== "never";
  const docs = await listDocs();
  const quoteExpiry = await (await import("@/lib/invoices")).quoteExpiryOn(); // Books Spec P2-11
  const todayQ = todayISO();
  const it = await import("@/lib/invoice-tracking"); // Books Spec P2-14
  const viewed = (await it.trackingOn()) ? await it.viewsFor(docs.filter((d) => d.kind === "invoice").map((d) => d.id)) : new Map<number, import("@/lib/invoice-tracking").ViewInfo>();
  const invoices = docs.filter((d) => d.kind === "invoice");
  const ar = await receivablesAging(today);
  const buckets = agingBuckets(agingDays((await getSettings()) as unknown as Record<string, unknown>)); // item 72
  const customers = [...new Set(docs.filter((d) => d.status === "open").map((d) => d.customerName))].sort();
  return (
    <>
      <p data-not-active="invoice-email" className="mb-4 rounded-xl border border-[#E8B400]/50 bg-[#FFF8E1] px-4 py-3 text-sm text-[#5C4600]">
        <b>Not active yet:</b> emailing invoices, reminders and online invoice payment. Invoice emails and reminders wait for Abraham&rsquo;s approval of the wording customers see; online payment needs Sola connected. Print or save the PDF and send it yourself for now.
      </p>
      <Steps steps={["Fastest way: type the booking number under Make one from a booking and press Make draft.", "Or fill in New invoice, quote or credit note by hand: customer, items, prices, then Save.", "Open the invoice number in the list to check it, print it or save it as a PDF and send it.", "When the customer pays, type the date, amount and how they paid in the Record a payment column and press Save."]} />
      <Card title="Make One From a Booking" note="Copies the booking's items, delivery fee and sales tax exactly as charged. Saved as a draft for you to check.">
        <form action={I.fromBookingAction} className="flex flex-wrap items-end gap-3">
          <Field label="Booking Number" hint="For example 1234."><input name="orderId" inputMode="numeric" className="input w-28" required /></Field>
          <Field label="Type" hint="Invoice = asks for payment. Quote = price offer only."><select aria-label="Type" name="kind" className="input"><option value="invoice">Invoice</option><option value="quote">Quote</option></select></Field>
          <Field label="Payment Terms (Days)" hint="Days the customer has to pay. 0 = due now."><input name="termsDays" type="number" min={0} max={365} defaultValue={settings.invoiceTermsDays ?? "0"} className="input w-24" /></Field>
          {quoteDays && <Field label="Quote Good for (Days)" hint="Used only when the type is Quote."><input name="quoteDays" type="number" min={0} max={365} defaultValue={quoteDays} className="input w-24" data-quote-days /></Field>}
          <Save label="Make Draft" />
        </form>
      </Card>
      <Card title="New Invoice, Quote or Credit Note" note="Schools and institutions that pay by check: set payment terms. Tax-exempt customers: enter the certificate number (attach the certificate on the old form below if needed).">
        <form action={I.createDocAction} className="space-y-3">
          <Grid>
            <Field label="Type" hint="A credit note gives money back on an invoice."><select aria-label="Type" name="kind" className="input"><option value="invoice">Invoice</option><option value="quote">Quote</option><option value="credit_note">Credit Note</option></select></Field>
            <Field label="Customer or School" hint="Start typing to pick an existing customer."><input name="customerName" list="book-customers" className="input" required /><datalist id="book-customers">{customers.map((c) => <option key={c} value={c} />)}</datalist></Field>
            <Field label="Email"><input name="customerEmail" type="email" className="input" /></Field>
            <Field label="Phone"><input name="customerPhone" type="tel" inputMode="tel" className="input" placeholder="845-415-7585" /></Field>
            <Field label="Billing Address" wide><input name="billingAddress" className="input" /></Field>
            <Field label="Date"><input type="date" name="issueDate" defaultValue={today} className="input" /></Field>
            <Field label="Payment Terms (Days)"><input name="termsDays" type="number" min={0} max={365} defaultValue={settings.invoiceTermsDays ?? "0"} className="input" /></Field>
            {quoteDays && <Field label="Quote Good for (Days)" hint="Used only when the type is Quote."><input name="quoteDays" type="number" min={0} max={365} defaultValue={quoteDays} className="input" /></Field>}
            <Field label="Booking Number (Optional)"><input name="orderId" inputMode="numeric" className="input" /></Field>
            <Field label="Credit Note for Invoice" hint="Only for a credit note: the invoice it belongs to.">
              <select aria-label="Related Invoice" name="relatedInvoiceId" className="input" defaultValue="">
                <option value="">Not a Credit Note</option>
                {invoices.filter((i) => i.status === "open").map((i) => <option key={i.id} value={i.id}>{i.number ?? `Number ${i.id}`} · {i.customerName}</option>)}
              </select>
            </Field>
          </Grid>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead><tr><th className="th">Item or Service (One per Line)</th><th className="th">Quantity</th><th className="th">Price Each ($)</th></tr></thead>
              <tbody>
                {Array.from({ length: 5 }, (_, i) => (
                  <tr key={i}>
                    <td className="td"><input name={`desc${i}`} className="input py-1" /></td>
                    <td className="td w-24"><input name={`qty${i}`} type="number" min={1} defaultValue={1} className="input py-1" /></td>
                    <td className="td w-40"><input name={`price${i}`} inputMode="decimal" className="input py-1" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Grid>
            <Field label="Discount ($)" hint="Leave empty for no discount."><input name="discount" inputMode="decimal" className="input" /></Field>
            <Field label="Sales Tax ($, as Charged)" hint="The sales tax amount on this invoice."><input name="tax" inputMode="decimal" className="input" /></Field>
            <Field label="Deposit Required ($)" hint="Amount to pay before the event, if any."><input name="deposit" inputMode="decimal" className="input" /></Field>
            <Field label="Tax Exempt" hint="Check for a school or organization that does not pay sales tax."><input type="checkbox" name="taxExempt" className="h-5 w-5" /></Field>
            <Field label="Exempt Certificate Number" hint="From the customer's tax exempt certificate."><input name="exemptCertNo" className="input" /></Field>
            <Field label="Notes on the Document" wide hint="The customer sees these notes on the invoice."><input name="notes" className="input" /></Field>
          </Grid>
          <label className="block text-sm"><input type="checkbox" name="issue" /> Issue now (otherwise it&rsquo;s saved as a draft)</label>
          <Save label="Save" />
        </form>
      </Card>
      <Card title="Receivables Aging" note="What customers owe on issued invoices, by how late it is.">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          {buckets.map((b) => <Stat key={b} label={b === "current" ? "Not Due Yet" : `${b} days late`} value={money(ar.filter((x) => x.bucket === b).reduce((s, x) => s + x.balanceCents, 0))} />)}
        </div>
      </Card>
      <Card title="Invoices, Quotes and Credit Notes">
        <Table
          head={["Number (Open It)", "Type", "Customer (Statement)", "Date", "Due Date", "Total", "Still Owed", "Status", "Record a Payment"]}
          empty="Nothing yet."
          minWidth={1150}
          rows={docs.map((d) => [
            <a key="n" className="font-bold text-navy underline" href={`/admin/bookkeeping/invoice/${d.id}`}>{d.number ?? `Number ${d.id}`}</a>,
            KIND_NAME[d.kind as DocKind] ?? d.kind,
            <a key="c" className="underline" href={`/admin/bookkeeping/statement?c=${encodeURIComponent(d.customerName)}`}>{d.customerName}</a>,
            d.issueDate,
            d.kind === "invoice" ? d.dueDate : quoteExpiry && d.kind === "quote" ? `Good until ${d.dueDate}` : "—",
            money(d.amountCents),
            d.kind === "invoice" ? <b key="b">{money(d.balanceCents)}</b> : "—",
            quoteExpiry && d.kind === "quote" && d.display === "Sent" && d.dueDate < todayQ ? <span key="s" className="font-bold text-muted" data-quote-expired>Expired</span> : <span key="s" className={d.display === "Overdue" ? "font-bold text-[#C83A2F]" : d.display === "Paid" ? "font-bold text-[#13895C]" : ""}>
              {d.display}
              {viewed.has(d.id) ? (
                <span className="block text-xs text-muted" data-invoice-viewed title={`First ${viewed.get(d.id)!.first.toLocaleString("en-US", { timeZone: "America/New_York" })}`}>
                  Viewed {viewed.get(d.id)!.last.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" })}
                </span>
              ) : null}
            </span>,
            d.kind === "invoice" && d.status === "open" && d.balanceCents > 0 ? (
              <form key="p" action={A.payInvoiceAction} className="flex flex-wrap gap-1">
                <input type="hidden" name="invoiceId" value={d.id} />
                <input type="date" name="date" defaultValue={today} className="input w-36 py-1 text-xs" />
                <input name="amount" placeholder="Amount $" aria-label="Amount paid" className="input w-24 py-1 text-xs" />
                <select name="method" aria-label="How paid" className="input w-24 py-1 text-xs" defaultValue={d.orderId && recordOff.includes("check") ? undefined : "check"}>{([["check", "Check"], ["zelle", "Zelle"], ["cash", "Cash"], ["bank", "Bank"], ["other", "Other"]] as const).filter(([v]) => !(d.orderId && recordOff.includes(v))).map(([v, l]) => <option key={v} value={v}>{l}</option>)}{own.map((m) => <option key={m.value} value={m.value} data-own-method>{m.label}</option>)}</select>
                <input name="checkNo" placeholder={refAsked ? "Check or reference number" : "Check number"} aria-label={refAsked ? "Check or reference number" : "Check number"} className="input w-28 py-1 text-xs" />
                <button className="text-xs font-bold text-navy">Save</button>
              </form>
            ) : "",
          ])}
        />
      </Card>
    </>
  );
}

async function Expenses({ cats }: { cats: string[] }) {
  const rec = await db.select().from(schema.bookRecurring).orderBy(asc(schema.bookRecurring.nextDate));
  const projects = await db.select({ id: schema.taskProjects.id, name: schema.taskProjects.name }).from(schema.taskProjects).where(eq(schema.taskProjects.status, "open"));
  const products = await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).orderBy(asc(schema.products.name));
  // Books Spec P2-47: paste a receipt's text, read in the browser as a suggestion (Books Options, Off to start)
  const rtOn = await (await import("@/lib/books-receipt-text")).receiptTextOn();
  return (
    <>
      <Steps steps={["For anything the business paid for, fill in Record an expense and press Save entry.", "Attach a photo of the receipt so the accountant can see it.", "Repairs on a rental item: choose the item, so it shows against that item's profit.", "For things paid every month (phone, insurance, software), add them once under Recurring expenses; on each date press Paid now or Add as a bill."]} />
      {rtOn && (
        <Card title="Paste Receipt Text" note="Paste the words of a receipt (from an emailed receipt, a PDF, or your phone's copy text from a photo). The store, date, total and sales tax found are filled into Record an Expense below. Check each one before you press Save Entry; nothing is saved until then, and the text never leaves this page.">
          <ReceiptTextBox />
        </Card>
      )}
      <Card title="Record an Expense" note="Repairs on a rental item: choose the item so it counts against that item's profit.">
        <EntryForm tab="expenses" kinds={["expense"]} cats={cats} id="expense-entry">
          <Field label="Project (Tasks)" hint="Optional: link the cost to a project in Tasks.">
            <select aria-label="Project" name="projectId" className="input" defaultValue="">
              <option value="">No Project</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Rental Item (Repairs)" hint="Only for a repair or part for one rental item.">
            <select aria-label="Product" name="productId" className="input" defaultValue="">
              <option value="">Not for One Item</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        </EntryForm>
      </Card>
      <Card title="Recurring Expenses and Subscriptions" note="On each date, press Paid now (records the expense) or Add as a bill (not paid yet, goes to Bills I owe). The date then moves to the next one. Stop ends it.">
        <form action={A.addRecurringAction} className="mb-4 space-y-3">
          <Grid>
            <Field label="Vendor or Subscription" hint="For example: phone company, insurance."><input name="vendor" className="input" required /></Field>
            <Field label="Amount ($)" hint="The usual amount each time."><input name="amount" inputMode="decimal" className="input" required /></Field>
            <Field label="How Often">
              <select aria-label="Frequency" name="frequency" className="input" defaultValue="monthly"><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option></select>
            </Field>
            <Field label="Next Date" hint="The next day it is due."><input type="date" name="nextDate" className="input" required /></Field>
            <Field label="Category"><CategorySelect categories={cats} /></Field>
            <Field label="Payment Method"><MethodSelect /></Field>
          </Grid>
          <Save label="Add Recurring Expense" />
        </form>
        <Table
          head={["Vendor", "Amount", "How Often", "Next Date", "Category", "Record This Time", "Stop It"]}
          empty="No recurring expenses yet."
          rows={rec.map((r) => [
            r.vendor,
            money(r.amountCents),
            r.frequency[0].toUpperCase() + r.frequency.slice(1),
            r.nextDate,
            r.category ?? "—",
            r.active ? (
              <div className="flex gap-2">
                <form action={A.recordRecurringAction}><input type="hidden" name="id" value={r.id} /><button className="text-xs font-bold text-navy">Paid Now</button></form>
                <form action={A.recordRecurringAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="as" value="bill" /><button className="text-xs font-bold text-navy">Add as a Bill</button></form>
              </div>
            ) : <span className="text-muted">Stopped</span>,
            r.active ? <form action={A.stopRecurringAction}><input type="hidden" name="id" value={r.id} /><button className="text-xs font-bold text-[#C83A2F]">Stop</button></form> : "",
          ])}
        />
      </Card>
      <Card title="Recent Expenses">
        <EntryRows entries={await recent(["expense", "processor_fee"])} tab="expenses" correction={await correctionChoice()} />
      </Card>
    </>
  );
}

async function Bills({ cats, today }: { cats: string[]; today: string }) {
  // Deep check Nov 30 06:00 A25: the latest 100, plus every bill not paid in full however old (it could no longer be paid)
  const latestBills = await db.select().from(schema.bookBills).orderBy(desc(schema.bookBills.id)).limit(100);
  const seenBills = new Set(latestBills.map((b) => b.id));
  const unpaidBills = (await db.select().from(schema.bookBills).where(and(ne(schema.bookBills.status, "void"), sql`${schema.bookBills.amountCents} > COALESCE((SELECT SUM(e.amount_cents) FROM book_entries e WHERE e.bill_id = ${schema.bookBills.id}), 0)`)).orderBy(desc(schema.bookBills.id))).filter((b) => !seenBills.has(b.id));
  const bills = [...latestBills, ...unpaidBills].sort((a, b) => b.id - a.id);
  const open = new Map((await openBills()).map((b) => [b.id, b]));
  const creditsOn = await (await import("@/lib/books-bill-credits")).billCreditsOn(); // Q15
  const aging = await payablesAging(today);
  const buckets = agingBuckets(agingDays((await getSettings()) as unknown as Record<string, unknown>)); // item 72
  const BC = await import("@/lib/books-bill-checks"); // Books Spec P2-38 to P2-40
  const dupCheck = await BC.duplicateCheckOn();
  const waiting = await BC.billsWaiting();
  const waitingIds = new Set(waiting.map((w) => w.bill.id));
  const isOwner = (await (await import("@/lib/auth")).currentStaff())?.role === "owner";
  const BL = await import("@/lib/books-bill-lines"); // Books Spec P2-37
  const openList = bills.filter((b) => b.status !== "void" && open.has(b.id));
  const lineDetails = (await BL.billLinesOn()) ? await BL.billDetails(openList.map((b) => b.id)) : null;
  return (
    <>
      {lineDetails && openList.length > 0 && (
        <Card title="Bill Lines and Purchase Orders" note={'One line per row, like "Stakes, 120.00". The lines and the tax must add up to the bill. Nothing in the books changes.'}>
          <div className="space-y-4" data-bill-lines>
            {openList.slice(0, 30).map((b) => {
              const d = lineDetails.get(b.id);
              return (
                <form key={b.id} action={A.saveBillLinesAction} className="space-y-2 border-b border-line pb-4">
                  <input type="hidden" name="id" value={b.id} />
                  <div className="font-bold">
                    Bill Number {b.id}: {b.vendor}, {money(b.amountCents)}
                    {d?.poNumber ? `, purchase order ${d.poNumber}${d.poCents !== null ? ` (${money(d.poCents)}${d.poCents !== b.amountCents ? `, difference ${money(b.amountCents - d.poCents)}` : ""})` : ""}` : ""}
                  </div>
                  <Grid>
                    <Field label="Lines" wide><textarea aria-label="Lines" name="lines" rows={3} className="input" defaultValue={d ? d.lines.map((l) => `${l.description}, ${(l.cents / 100).toFixed(2)}`).join("\n") : ""} /></Field>
                    <Field label="Sales Tax on the Bill ($)"><input name="tax" inputMode="decimal" className="input" defaultValue={d?.taxCents ? (d.taxCents / 100).toFixed(2) : ""} /></Field>
                    <Field label="Purchase Order Number"><input name="po" className="input" defaultValue={d?.poNumber ?? ""} /></Field>
                  </Grid>
                  <Save />
                </form>
              );
            })}
          </div>
        </Card>
      )}
      {waiting.length > 0 && (
        <Card title={`Bills Waiting for the Owner's OK (${waiting.length})`} note="These can be paid only after the Owner approves them. Nothing is paid by itself.">
          <div data-bills-waiting>
            <Table
              head={["Bill Number", "Vendor", "Amount", "Due Date", "Bill", "Earlier Bills From This Vendor", ...(isOwner ? ["Approve"] : [])]}
              empty=""
              minWidth={760}
              rows={waiting.map((w) => [
                w.bill.id,
                w.bill.vendor,
                money(w.bill.amountCents),
                w.bill.dueDate,
                w.bill.fileId ? <a key="f" className="text-navy underline" href={`/admin/bookkeeping/files/${w.bill.fileId}`} target="_blank">View</a> : "No file",
                w.earlierCount ? `${w.earlierCount}; last ${money(w.lastEarlier!.amountCents)} on ${w.lastEarlier!.billDate}` : "None (first bill from this vendor)",
                ...(isOwner ? [<form key="a" action={A.approveBillAction}><input type="hidden" name="id" value={w.bill.id} /><ConfirmSubmit message={`Approve bill number ${w.bill.id} for ${money(w.bill.amountCents)}? It can then be paid.`} className="text-xs font-bold text-navy">Approve</ConfirmSubmit></form>] : []),
              ])}
            />
          </div>
        </Card>
      )}
      <Steps steps={["When a bill arrives that is not paid yet, fill in New bill with the due date and press Save bill.", "Bills due soon show on the Overview page under Reminders.", "When you pay it, type the date and amount in the Pay column and press Pay. A part payment is fine; the rest stays owed.", "Entered by mistake? Type the reason and press Void. It stays on record as voided."]} />
      <Card title="New Bill" note="A bill is money the business owes and has not paid yet.">
        <form action={A.addBillAction} className="space-y-3">
          <Grid>
            <Field label="Vendor" hint="Who sent the bill."><input name="vendor" className="input" required /></Field>
            <Field label="Amount ($)" hint="The total on the bill."><input name="amount" inputMode="decimal" className="input" required /></Field>
            <Field label="Bill Date" hint="The date printed on the bill."><input type="date" name="billDate" defaultValue={today} className="input" /></Field>
            <Field label="Due Date" hint="The last day to pay it."><input type="date" name="dueDate" className="input" required /></Field>
            <Field label="Category"><CategorySelect categories={cats} /></Field>
            <Field label="Bill (PDF or Photo)" hint="Attach a copy of the bill."><FileInput /></Field>
            <Field label="Notes" wide><input name="notes" className="input" /></Field>
            {dupCheck && <Field label="This Is a Different Bill" hint="Tick only if a bill with the same vendor and amount is already entered and this one is not the same."><input type="checkbox" name="different" className="h-5 w-5" data-different-bill /></Field>}
          </Grid>
          <Save label="Save Bill" />
        </form>
      </Card>
      <Card title="Payables Aging" note="What the business owes on open bills, by how late it is.">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          {buckets.map((b) => <Stat key={b} label={b === "current" ? "Not Due Yet" : `${b} days late`} value={money(aging.filter((x) => x.bucket === b).reduce((s, x) => s + x.balanceCents, 0))} />)}
        </div>
      </Card>
      <Card title="Bills">
        <Table
          head={["Bill Number", "Vendor", "Due Date", "Amount", "Paid so Far", "Still Owed", "Pay It", ...(creditsOn ? ["Supplier Credit"] : []), "Void (Entered by Mistake)"]}
          empty="No bills yet."
          minWidth={1000}
          rows={bills.map((b) => {
            const o = open.get(b.id);
            const late = o && o.balanceCents > 0 && b.dueDate < today;
            return [
              b.id,
              <>{b.vendor}{b.fileId ? <> · <a className="text-navy underline" href={`/admin/bookkeeping/files/${b.fileId}`} target="_blank">bill</a></> : null}</>,
              <span className={late ? "font-bold text-[#C83A2F]" : ""}>{b.dueDate}{late ? " · overdue" : ""}</span>,
              money(b.amountCents),
              o ? money(o.paidCents) : "—",
              b.status === "void" ? <span className="text-muted">void</span> : <b>{money(o?.balanceCents ?? 0)}</b>,
              b.status === "open" && (o?.balanceCents ?? 0) > 0 && waitingIds.has(b.id) ? (
                <span key="w" className="text-xs text-muted">Waiting for the Owner&rsquo;s OK</span>
              ) : b.status === "open" && (o?.balanceCents ?? 0) > 0 ? (
                <form action={A.payBillAction} className="flex flex-wrap gap-1">
                  <input type="hidden" name="billId" value={b.id} />
                  <input type="date" name="date" defaultValue={today} className="input w-36 py-1 text-xs" />
                  <input name="amount" placeholder="Amount $" aria-label="Amount paid" className="input w-24 py-1 text-xs" />
                  <MethodSelect />
                  <button className="text-xs font-bold text-navy">Pay</button>
                </form>
              ) : "—",
              ...(creditsOn
                ? [
                    b.status === "open" && (o?.balanceCents ?? 0) > 0 ? (
                      <form key="cr" action={A.addBillCreditAction} className="flex flex-wrap gap-1" data-bill-credit>
                        <input type="hidden" name="billId" value={b.id} />
                        <input type="date" name="date" defaultValue={today} aria-label="Credit date" className="input w-36 py-1 text-xs" />
                        <input name="amount" placeholder="Credit $" aria-label="Credit amount" className="input w-24 py-1 text-xs" />
                        <input name="note" placeholder="Note" aria-label="Credit note" className="input w-28 py-1 text-xs" />
                        <button className="text-xs font-bold text-navy">Add Credit</button>
                      </form>
                    ) : o?.creditCents ? money(o.creditCents) : "—",
                  ]
                : []),
              b.status === "open" ? (
                <form action={A.voidBillAction} className="flex gap-1"><input type="hidden" name="id" value={b.id} /><input name="reason" placeholder="Reason" aria-label="Reason to void" className="input w-28 py-1 text-xs" /><ConfirmSubmit message="Void this bill? It stays on record as voided." className="text-xs font-bold text-[#C83A2F]">Void</ConfirmSubmit></form>
              ) : "—",
            ];
          })}
        />
      </Card>
    </>
  );
}

/** Books deep check B-16 (Dec 3, 2026): no Sola rate = every estimated fee is $0; said on the Overview and here. */
async function SolaRateWarning() {
  const { SOLA_RATE_MISSING, solaRateMissing } = await import("@/lib/books");
  if (!solaRateMissing(await getSettings())) return null;
  return (
    <p className="card mb-4 border-l-4 border-sun p-4 text-sm" data-sola-rate-missing>
      {SOLA_RATE_MISSING}
    </p>
  );
}

/** B-16: with "Sola fees in the books" set to the monthly statement (Books Options), the month's real fees in one step. */
async function SolaMonthlyFees() {
  const { booksOption } = await import("@/lib/books-options");
  if (booksOption((await getSettings()) as unknown as Record<string, unknown>, "booksSolaFees") !== "monthly") return null;
  const last = todayISO().slice(0, 7);
  const prev = new Date(Date.UTC(Number(last.slice(0, 4)), Number(last.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
  return (
    <Card title="Add This Month's Sola Fees From the Statement" note="One entry for the month, dated its last day, with the statement attached. Each month can be entered once.">
      <form action={A.addSolaFeesAction} className="space-y-3" data-sola-monthly>
        <Grid>
          <Field label="Month" hint="The month on the Sola statement."><input type="month" name="month" defaultValue={prev} className="input" required /></Field>
          <Field label="Total Fees ($)" hint="The total fees on the statement, for example 84.37."><input name="amount" inputMode="decimal" placeholder="0.00" className="input" required /></Field>
          <Field label="Statement" hint="The Sola statement, PDF or photo."><FileInput /></Field>
        </Grid>
        <Save label="Add Sola Fees" />
      </form>
    </Card>
  );
}

async function Processor({ from, to, pct, fixed }: { from: string; to: string; pct: string; fixed: string }) {
  const v = processorView(await entriesBetween(from, to), pct, fixed);
  return (
    <>
      <Steps steps={["Pick the dates to check.", "Card payments made through Sola are listed with the estimated fee and the amount expected at the bank.", "When the Sola monthly statement comes, add the real fee as an expense with the type Processor fee.", "Compare Expected deposits with the bank statement."]} />
      <RangeForm tab="processor" from={from} to={to} />
      <NotActive k="payments" />
      <SolaRateWarning />
      <SolaMonthlyFees />
      <Card title="Sola Payments, Fees and Net Deposits" note={`Estimated with your Sola rate (${pct}% + ${money(Number(fixed) || 0)} per payment; change it under Settings). Enter the actual monthly fees from the Sola statement as a "Processor fee" expense so the books match the bank.`}>
        <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Card Payments" value={money(v.grossCents)} />
          <Stat label="Estimated Fees" value={money(v.estFeesCents)} />
          <Stat label="Expected Deposits" value={money(v.grossCents - v.estFeesCents)} />
          <Stat label="Actual Fees Entered" value={money(v.actualFeesCents)} />
        </div>
        <Table
          head={["Date", "Booking", "Sola Reference", "Payment", "Estimated Fee", "Expected at the Bank"]}
          empty="No Sola payments in this range."
          rows={v.rows.map((r) => [r.date, r.orderId ? <Link className="text-navy underline" href={orderPath(r.orderId)}>Booking Number {1000 + Number(r.orderId)}</Link> : "—", r.ref ?? "—", money(r.grossCents), money(r.feeCents), <b>{money(r.netCents)}</b>])}
        />
      </Card>
    </>
  );
}

/** Stripe fees and payouts (phone payments), pulled with the read-only Stripe key; each fee is in the books. */
async function StripeFees({ from, to }: { from: string; to: string }) {
  const { stripeBooks } = await import("@/lib/stripe-ops");
  const { lines, payouts } = await stripeBooks(from, to);
  const pay = lines.filter((l) => l.type === "charge" || l.type === "payment");
  const fees = lines.reduce((n, l) => n + l.feeCents, 0);
  const when = (d: Date | null) => (d ? d.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" }) : "—");
  // Deep check Nov 30 W: Stripe gives a payout's arrival as a day (midnight UTC); read in New York time it showed the day before
  const arrives = (d: Date | null) => (d ? d.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }) : "—");
  return (
    <>
      <Steps steps={["Pick the dates to check.", "Press Update from Stripe to bring in the newest payments, fees and payouts.", "Each Stripe fee is added to the books by itself.", "Match each payout with the deposit on the bank statement."]} />
      <RangeForm tab="stripe" from={from} to={to} />
      {!process.env.STRIPE_READ_KEY && (
        <p className="card mb-4 border-l-4 border-sun p-4 text-sm">
          <b>Not active yet:</b> Stripe fees come in with a read-only Stripe key (STRIPE_READ_KEY in Vercel).
        </p>
      )}
      <Card title="Stripe Payments, Fees and Payouts" note="Phone payments by keypad go through Stripe. Each Stripe fee is entered in the books as a Stripe fees processor fee; each payout is the deposit you see at the bank.">
        <form action={A.syncStripeAction} className="mb-4">
          <button className="btn-dark !py-1.5 text-sm" disabled={!process.env.STRIPE_READ_KEY}>Update From Stripe</button>
        </form>
        <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Card Payments" value={money(pay.reduce((n, l) => n + l.amountCents, 0))} />
          <Stat label="Stripe Fees" value={money(fees)} />
          <Stat label="Net" value={money(pay.reduce((n, l) => n + l.netCents, 0))} />
          <Stat label="Paid Out to the Bank" value={money(payouts.filter((p) => p.status === "paid").reduce((n, p) => n + p.amountCents, 0))} />
        </div>
        <Table
          head={["Date", "Type", "Booking", "Amount", "Stripe Fee", "Amount After the Fee"]}
          empty="No Stripe lines in this range."
          rows={lines.map((l) => [when(l.happenedAt), l.type.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()), l.orderId ? <Link className="text-navy underline" href={orderPath(l.orderId)}>Order Number {orderNumber(l.orderId)}</Link> : "—", money(l.amountCents), money(l.feeCents), <b>{money(l.netCents)}</b>])}
        />
      </Card>
      <Card title="Payouts to the Bank" note="Match each payout to the deposit on the bank statement.">
        <Table head={["Sent by Stripe", "Arrives at the Bank", "Amount", "Status"]} empty="No payouts in this range." rows={payouts.map((p) => [when(p.createdAt), arrives(p.arrivalDate), money(p.amountCents), p.status])} />
      </Card>
    </>
  );
}

async function Bank({ cats }: { cats: string[] }) {
  const ofxOn = (await (await import("@/lib/books-options")).booksOptionNow("booksBankFileTypes")) === "csvOfx"; // Books Spec P1-21
  // A25: the latest 300, plus every line still waiting to be matched, however old
  const latestLines = await db.select().from(schema.bookBankLines).orderBy(desc(schema.bookBankLines.lineDate), desc(schema.bookBankLines.id)).limit(300);
  const seenLines = new Set(latestLines.map((l) => l.id));
  const waitingLines = (await db.select().from(schema.bookBankLines).where(eq(schema.bookBankLines.status, "unmatched")).orderBy(desc(schema.bookBankLines.lineDate), desc(schema.bookBankLines.id))).filter((l) => !seenLines.has(l.id));
  const lines = [...latestLines, ...waitingLines].sort((a, b) => (a.lineDate === b.lineDate ? b.id - a.id : a.lineDate < b.lineDate ? 1 : -1));
  const unmatched = lines.filter((l) => l.status === "unmatched");
  const SG = await import("@/lib/bank-suggest"); // Books Spec P1-23
  const suggest = (await SG.suggestionsOn()) ? await SG.suggestFor(unmatched) : new Map<number, import("@/lib/bank-suggest").Suggestion>();
  const LT = await import("@/lib/bank-line-tools"); // Books Spec P1-22, P1-24
  const tools = await LT.lineToolsOn();
  const IU = await import("@/lib/books-import-undo"); // Books Spec P3-13
  const batches = (await IU.importUndoOn()) ? await IU.importBatches() : null;
  const matchDays = bankMatchDays((await getSettings()) as unknown as Record<string, unknown>); // Numbers card, empty 5
  const pairs = tools ? await LT.transferPairs(matchDays) : new Map<number, number>();
  return (
    <>
      <Steps steps={["Download the statement as a CSV file from the bank or credit card website.", "Choose Bank account or Credit card, choose the file and press Upload and match.", "Most lines match by themselves. For each line under Not matched: type the entry number and press Match, choose a category and press Add to books, or press Ignore for a move between your own accounts.", "When Not matched is empty, the books match the bank."]} />
      <Card title="Upload a Statement" note={`Download the CSV from your bank or card website and upload it here. Each line is matched to the books automatically (same amount within ${matchDays} ${matchDays === 1 ? "day" : "days"}, or a Sola batch deposit). Lines already uploaded are skipped.`}>
        <form action={A.importStatementAction} className="flex flex-wrap items-end gap-3">
          <Field label="Account" hint="Which statement this is.">
            <select aria-label="Account" name="account" className="input"><option value="bank">Bank Account</option><option value="card">Credit Card</option></select>
          </Field>
          {ofxOn ? (
            <Field label="Bank File (CSV, OFX or QFX)" hint="The file downloaded from the bank."><input type="file" name="file" accept=".csv,text/csv,.ofx,.qfx" className="input py-2 text-sm" required data-ofx-on /></Field>
          ) : (
            <Field label="CSV File" hint="The file downloaded from the bank."><input type="file" name="file" accept=".csv,text/csv" className="input py-2 text-sm" required /></Field>
          )}
          <Save label="Upload and Match" />
        </form>
        <form action={A.autoMatchAction} className="mt-3"><button className="text-sm font-bold text-navy underline">Try Matching Again</button></form>
      </Card>
      {batches && batches.length > 0 && (
        <Card title="Last Uploads" note="Undo an upload made by mistake (the wrong file or account). Nothing is deleted: its lines are set aside as ignored.">
          <div data-import-batches>
            <Table
              head={["Uploaded", "File", "Account", "Lines", "Matched", "Undo"]}
              empty=""
              minWidth={700}
              rows={batches.map((b) => [
                b.at.toLocaleString("en-US", { timeZone: "America/New_York" }),
                b.importName || "—",
                accountName(b.account),
                b.lines,
                b.matched,
                b.undone ? "Undone" : b.blocked ? <span key="b" className="text-xs text-muted">Not possible: {b.blocked}</span> : (
                  <form key="u" action={A.undoImportAction}>
                    <input type="hidden" name="key" value={b.key} />
                    <ConfirmSubmit message={`Undo the upload of ${b.importName || "this file"} (${b.lines} lines)? They are set aside, not deleted.`} className="text-xs font-bold text-navy">Undo</ConfirmSubmit>
                  </form>
                ),
              ])}
            />
          </div>
        </Card>
      )}
      <Card title={`Not matched (${unmatched.length})`} note="Match by hand with the entry number(s) from All entries, add the missing income or expense first, or mark a line as ignored (for example a transfer between your own accounts).">
        <Table
          head={["Date", "Account", "Description From the Bank", "Amount", "What to Do"]}
          empty="Everything is matched."
          minWidth={900}
          rows={unmatched.map((l) => [
            l.lineDate,
            accountName(l.account),
            <span key="d">
              {maskAccountNumbers(l.description)}
              {l.matchNote && <span className="block text-xs font-bold text-[#C83A2F]" data-late-line>{l.matchNote}</span>}
              {(() => {
                const g = suggest.get(l.id);
                if (!g) return null;
                return (
                  <span className="mt-1 flex flex-wrap items-center gap-2 text-xs" data-suggestion={g.confidence}>
                    <span>Suggested: {g.kind === "entry" ? `entry number ${g.entryId}` : g.category} ({g.confidence}; {g.reason})</span>
                    {g.kind === "entry" ? (
                      <form action={A.matchLineAction}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="entryIds" value={g.entryId} /><button className="font-bold text-navy underline">Use</button></form>
                    ) : (
                      <form action={A.categorizeLineAction}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="category" value={g.category} /><button className="font-bold text-navy underline">Use</button></form>
                    )}
                  </span>
                );
              })()}
            </span>,
            <b className={l.amountCents < 0 ? "text-[#C83A2F]" : ""}>{money(l.amountCents)}</b>,
            <div className="flex flex-wrap gap-2">
              <form action={A.matchLineAction} className="flex gap-1"><input type="hidden" name="id" value={l.id} /><input name="entryIds" placeholder="Entry number" aria-label="Entry number(s), separated by commas" className="input w-28 py-1 text-xs" /><button className="text-xs font-bold text-navy">Match</button></form>
              <form action={A.matchLineAction}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="ignore" value="1" /><button className="text-xs font-bold text-muted">Ignore</button></form>
              <form action={A.categorizeLineAction} className="flex gap-1">
                <input type="hidden" name="id" value={l.id} />
                <select name="category" className="input w-36 py-1 text-xs" defaultValue="" aria-label="Category">
                  <option value="">Choose a Category</option>
                  {(l.amountCents < 0 ? cats : ["Bookings", "Invoices", "Other income"]).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <button className="text-xs font-bold text-navy">Add to Books</button>
              </form>
              {tools && (
                <div className="flex w-full flex-wrap gap-2" data-line-tools>
                  <form action={A.transferLineAction} className="flex gap-1">
                    <input type="hidden" name="id" value={l.id} />
                    {pairs.get(l.id) && <input type="hidden" name="otherId" value={pairs.get(l.id)} />}
                    <ConfirmSubmit message={pairs.get(l.id) ? "Mark this line and its matching line on the other account as a transfer between your own accounts?" : "Mark this line as a transfer between your own accounts?"} className="text-xs font-bold text-navy">{pairs.get(l.id) ? "Transfer (Pair Found)" : "Transfer"}</ConfirmSubmit>
                  </form>
                  <form action={A.flagLineAction} className="flex gap-1">
                    <input type="hidden" name="id" value={l.id} />
                    <input name="question" placeholder="Question for the Owner" aria-label="Question for the Owner" className="input w-40 py-1 text-xs" />
                    <button className="text-xs font-bold text-navy">Flag for Owner</button>
                  </form>
                  <details className="text-xs">
                    <summary className="cursor-pointer font-bold text-navy">Split</summary>
                    <form action={A.splitLineAction} className="mt-1 space-y-1">
                      <input type="hidden" name="id" value={l.id} />
                      {[0, 1, 2, 3].map((i) => (
                        <div key={i} className="flex gap-1">
                          <select name={`category${i}`} className="input w-36 py-1 text-xs" defaultValue="" aria-label={`Category of part ${i + 1}`}>
                            <option value="">Choose a Category</option>
                            {(l.amountCents < 0 ? cats : ["Bookings", "Invoices", "Other income"]).map((c) => <option key={c} value={c}>{c}</option>)}
                          </select>
                          <input name={`amount${i}`} inputMode="decimal" placeholder="0.00" aria-label={`Amount of part ${i + 1}`} className="input w-24 py-1 text-xs" />
                        </div>
                      ))}
                      <button className="font-bold text-navy">Split Into Entries</button>
                    </form>
                  </details>
                </div>
              )}
            </div>,
          ])}
        />
      </Card>
      <Card title="Matched and Ignored">
        <Table head={["Date", "Account", "Description From the Bank", "Amount", "Matched To"]} empty="None yet." minWidth={800} rows={lines.filter((l) => l.status !== "unmatched").map((l) => [l.lineDate, accountName(l.account), maskAccountNumbers(l.description), money(l.amountCents), <span className="text-xs">{l.status === "ignored" ? `Ignored: ${l.matchNote ?? ""}` : l.matchNote}{/less than the estimate\)$/.test(l.matchNote ?? "") && (
              <form action={A.addSolaDifferenceAction} className="mt-1" data-sola-difference>
                <input type="hidden" name="lineId" value={l.id} />
                <button className="text-navy underline">Add the Difference as a Sola Fee</button>
              </form>
            )}</span>])} />
      </Card>
    </>
  );
}

/**
 * Books deep check B-08 (Dec 3, 2026): the sales of this year whose town is on no list ("Orange (check)"), each with its
 * booking and address; choosing the county adds the town to the list, and earlier sales from it move to that county.
 */
async function UnplacedTowns({ year }: { year: number }) {
  const { countyFor, ownerCountyTowns } = await import("@/lib/books");
  const extra = await ownerCountyTowns();
  const rows = (await db.execute(sql`SELECT DISTINCT ON (o.id) o.id, o.delivery_address FROM book_entries e JOIN orders o ON o.id = e.order_id WHERE e.entry_date BETWEEN ${`${year - 1}-12-01`}::date AND ${`${year}-11-30`}::date AND e.kind IN ('income', 'deposit', 'cancellation_fee', 'refund') ORDER BY o.id LIMIT 2000`)).rows as { id: number; delivery_address: string | null }[];
  const list = rows.filter((r) => countyFor(r.delivery_address, extra) === "Orange (check)").slice(0, 100);
  if (!list.length) return null;
  const counties = [...new Set([...Object.keys((await import("@/lib/books")).COUNTY_TOWNS), ...Object.keys(extra)])];
  const townOf = (a: string | null) => (a ?? "").split(",").map((x) => x.trim()).filter(Boolean).slice(-2, -1)[0] ?? "";
  return (
    <Card title="Sales with a Town We Could Not Place" note="These sales count as Orange (check) until you say which county the town is in. Choosing it adds the town to the list.">
      <div data-unplaced-towns>
        <Table
          head={["Booking", "Address", "This Town Is In"]}
          empty=""
          rows={list.map((r) => [
            <a key="o" className="text-navy underline" href={orderPath(r.id)}>Order Number {orderNumber(r.id)}</a>,
            r.delivery_address ?? "",
            <form key="f" action={A.placeTownAction} className="flex flex-wrap gap-1">
              <input name="town" defaultValue={townOf(r.delivery_address)} aria-label="Town" className="input w-36 py-1 text-xs" />
              <select name="county" aria-label="County" className="input w-32 py-1 text-xs">{counties.map((c) => <option key={c} value={c}>{c}</option>)}</select>
              <button className="text-xs font-bold text-navy underline">Save</button>
            </form>,
          ])}
        />
      </div>
      {(await (await import("@/lib/auth")).currentStaff())?.role === "owner" && <form action={A.undoBooksSettingsAction} className="mt-2" data-undo-books="towns">
          <input type="hidden" name="page" value="towns" />
          <button className="text-sm font-bold underline">Undo the Last Change</button>
        </form>}
    </Card>
  );
}

/** Books deep check B-13 (Dec 3, 2026): the tax-exempt sales of the year (Dec to Nov), without a certificate first. */
async function TaxExemptList({ year }: { year: number }) {
  const { taxExemptSales } = await import("@/lib/books-reports");
  const from = `${year - 1}-12-01`;
  const to = `${year}-11-30`;
  const x = await taxExemptSales(from, to);
  if (!x.rows.length) return null;
  return (
    <Card title="Tax-Exempt Sales" note={`Each tax-exempt sale from ${from} to ${to}, with the exempt number and the certificate. Sales without a certificate on file are first, in red.`}>
      <div data-tax-exempt-sales>
        <Table
          head={["Date Paid", "Booking", "Organization", "Exempt Number", "Amount", "County", "Certificate", "Form Sent"]}
          empty=""
          rows={x.rows.map((r) => [
            r.date,
            r.orderId ? <a key="o" className="text-navy underline" href={orderPath(r.orderId)}>Order Number {orderNumber(r.orderId)}</a> : "",
            r.organization,
            r.exemptNumber ?? "",
            money(r.cents),
            r.county,
            r.certificateOnFile ? <a key="f" className="text-navy underline" href={`/admin/bookkeeping/files/${r.fileId}`}>View</a> : <b key="n" className="text-[#C83A2F]">Not on file</b>,
            r.formSent ?? "",
          ])}
        />
        <a className="mt-3 inline-block text-sm font-bold text-navy underline" href={`/api/admin/books/export?report=tax-exempt&from=${from}&to=${to}&format=xlsx`}>Excel</a>
      </div>
    </Card>
  );
}

/** Books Spec P2-9: parent customers and their locations (only when groups are set in Books Options). */
async function CustomerGroups({ from, to }: { from: string; to: string }) {
  const g = await (await import("@/lib/books-customer-groups")).groupReport(from, to);
  if (!g) return null;
  return (
    <Card title="Customer Groups" note={`Money paid from ${from} to ${to} (less refunds) and what is still owed on open invoices, by group and member.`}>
      <div data-customer-groups>
        <Table head={["Group or Member", "Paid", "Still Owed"]} empty="" minWidth={480} rows={g.flatMap((x) => [[<b key="p">{x.parent}</b>, <b key="a">{money(x.paidCents)}</b>, <b key="o">{money(x.owedCents)}</b>], ...x.members.map((m) => [<span key="m" className="pl-4">{m.name}</span>, money(m.paidCents), money(m.owedCents)])])} />
      </div>
    </Card>
  );
}

/** Books Spec P5-10: this month and last month against the Owner's goals (only with goals set). */
async function Scorecard({ today }: { today: string }) {
  const G = await import("@/lib/books-goals");
  const month = today.slice(0, 7);
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
  const [now, before] = await Promise.all([G.scorecard(month), G.scorecard(last)]);
  if (!now || !before) return null;
  const show = (r: { actual: number; money: boolean }) => (r.money ? money(r.actual) : String(r.actual));
  return (
    <Card title="Goals" note={`This month (${month}, so far) and last month (${last}) against your monthly goals. Income is before sales tax, less refunds.`}>
      <div data-scorecard>
        <Table
          head={["Goal", "Target", "This Month so Far", "Last Month"]}
          empty=""
          minWidth={560}
          rows={now.map((r, i) => [r.name, r.money ? money(r.goal) : String(r.goal), <span key="n" className={r.met ? "font-bold text-[#13895C]" : ""}>{show(r)}</span>, <span key="l" className={before[i].met ? "font-bold text-[#13895C]" : "font-bold text-[#C83A2F]"}>{show(before[i])}</span>])}
        />
      </div>
    </Card>
  );
}

/** Books Spec P4-14: rental income by Jewish calendar season (only with "Income by Season" on). */
async function SeasonIncome({ from, to }: { from: string; to: string }) {
  const S = await import("@/lib/books-seasons");
  if (!(await S.seasonsOn())) return null;
  const rows = await S.incomeBySeason(from, to);
  return (
    <Card title="Income by Season" note={`Money paid from ${from} to ${to}, before sales tax and tips, less refunds, by the season of the event date.`}>
      <div data-season-income>
        <Table head={["Season", "Bookings", "Income"]} empty="Nothing in these dates." minWidth={420} rows={rows.map((r) => [r.season, r.bookings, money(r.cents)])} />
      </div>
    </Card>
  );
}

/** The last day of a month ("2026-02" gives "2026-02-28"). */
function lastDayOfMonth(month: string): string {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
}

/** Books Spec P4-12: profit grouped by customer, channel, who placed it, offer, season or item category (option on). */
async function ProfitBy({ from, to, dim }: { from: string; to: string; dim?: string }) {
  const P = await import("@/lib/books-profit-by");
  if (!(await P.profitByOn())) return null;
  const d = P.isDimension(dim) ? dim : "customer";
  const r = await P.profitBy(d, from, to);
  return (
    <Card title="Profit By" note={`Bookings with their event from ${from} to ${to} (not cancelled): money in the books less refunds, before sales tax and tips, against the costs entered with each booking number. A booking with several item categories counts under the one with the most list price.`}>
      <form method="get" action="/admin/bookkeeping" className="no-print mb-3 flex flex-wrap items-end gap-2" data-profit-by>
        <input type="hidden" name="tab" value="reports" />
        <input type="hidden" name="from" value={from} />
        <input type="hidden" name="to" value={to} />
        <label className="text-sm font-semibold">Group By{" "}
          <select name="pdim" defaultValue={d} className="input w-44 py-1 text-sm">
            {Object.entries(P.PROFIT_DIMENSIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <button className="btn-secondary">Show</button>
      </form>
      <PlanDownloads report="profit-by" from={from} to={to} />
      <Table head={[P.PROFIT_DIMENSIONS[d], "Bookings", "Money In", "Costs", "Profit"]} empty="No bookings in these dates." minWidth={520} rows={[...r.rows, ...(r.rows.length ? [r.total] : [])].map((x) => [x.name, x.bookings, money(x.incomeCents), money(x.costCents), money(x.profitCents)])} />
    </Card>
  );
}

/** Books Spec P5-6, P5-7, P5-9: budget, 90-day cash forecast and free to spend (only with the option on). */
async function Planning({ today, month }: { today: string; month: string }) {
  const P = await import("@/lib/books-planning");
  if (!(await P.planningOn())) return null;
  const [b, f, fr] = await Promise.all([P.budgetVsActual(month), P.cashForecast(today), P.freeToSpend(today)]);
  return (
    <>
      <Card title="Free to Spend (Estimate)" note={fr.warning}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3" data-free-to-spend>
          <Stat label="Cash in the Books" value={money(fr.cashCents)} />
          <Stat label={`Bills Due in ${fr.billDays} Days`} value={money(fr.billsCents)} />
          <Stat label="Sales Tax Not Paid" value={money(fr.taxCents)} />
          <Stat label="Deposits Held" value={money(fr.heldCents)} />
          <Stat label="Cushion" value={money(fr.cushionCents)} />
          <Stat label="Free to Spend" value={money(fr.freeCents)} />
        </div>
      </Card>
      <Card title="Cash Forecast, 90 Days" note={`Lowest point: ${money(f.lowCents)}. ${f.assumptions.join(" ")}`}>
        <div data-cash-forecast>
          <Table head={["Week", "Money In", "Money Out", "Cash at Week End"]} empty="" minWidth={520} rows={f.weeks.map((w) => [`${w.from} to ${w.to}`, money(w.inCents), money(w.outCents), <b key="e" className={w.endCents < 0 ? "text-[#C83A2F]" : ""}>{money(w.endCents)}</b>])} />
        </div>
      </Card>
      <Card title={`Budget, ${month}`} note="Each category's budget for the month (Books Options, Monthly Budget) against what the books show was spent.">
        <form method="get" className="mb-3 flex items-end gap-2">
          <input type="hidden" name="tab" value="reports" />
          <Field label="Month"><input type="month" name="budgetMonth" defaultValue={month} className="input" /></Field>
          <button className="btn-dark">Show</button>
        </form>
        <div data-budget>
          <Table head={["Category", "Budget", "Spent", "Left"]} empty="No budget lines yet (Books Options, Monthly Budget)." minWidth={480} rows={[...b.rows.map((r) => [r.category, money(r.budgetCents), money(r.actualCents), <span key="l" className={r.leftCents < 0 ? "font-bold text-[#C83A2F]" : ""}>{money(r.leftCents)}</span>]), ...(b.rows.length ? [[<b key="t">Total</b>, money(b.budgetCents), money(b.actualCents), money(b.budgetCents - b.actualCents)]] : [])]} />
        </div>
      </Card>
    </>
  );
}

/** Books Spec P2-31, P2-34: who prepared and reviewed a filed return, its proof, and amended returns. */
async function FilingExtras({ period }: { period: string }) {
  const x = await (await import("@/lib/books-tax-amend")).filingExtras(period);
  return (
    <div className="mt-2 space-y-2" data-filing-extras>
      {x.proofs.map((r) => (
        <span key={r.id} className="block text-xs">Prepared by {r.details.preparedBy}{r.details.reviewedBy ? `, reviewed by ${r.details.reviewedBy}` : ""}{r.fileId ? <> · <a className="text-navy underline" href={`/admin/bookkeeping/files/${r.fileId}`} target="_blank">Proof</a></> : null}</span>
      ))}
      {x.amended.map((r) => (
        <span key={r.id} className="block text-xs" data-amended-return>Amended on {r.startsOn}: {r.details.reason}{r.details.confirmation ? `, confirmation ${r.details.confirmation}` : ""}, change in tax {money(r.amountCents ?? 0)}{r.fileId ? <> · <a className="text-navy underline" href={`/admin/bookkeeping/files/${r.fileId}`} target="_blank">Proof</a></> : null}</span>
      ))}
      <details className="text-xs">
        <summary className="cursor-pointer font-bold text-navy">Add Filing Details</summary>
        <form action={A.taxProofAction} className="mt-1 flex flex-wrap items-end gap-2">
          <input type="hidden" name="period" value={period} />
          <Field label="Prepared By"><input name="preparedBy" className="input w-36" required /></Field>
          <Field label="Reviewed By"><input name="reviewedBy" className="input w-36" /></Field>
          <Field label="Proof (Confirmation Page)"><FileInput /></Field>
          <Save label="Save Details" />
        </form>
      </details>
      <details className="text-xs">
        <summary className="cursor-pointer font-bold text-navy">Record an Amended Return</summary>
        <form action={A.amendedReturnAction} className="mt-1 flex flex-wrap items-end gap-2">
          <input type="hidden" name="period" value={period} />
          <Field label="Date Filed"><input type="date" name="filedOn" className="input" required /></Field>
          <Field label="Reason"><input name="reason" className="input w-48" required /></Field>
          <Field label="Confirmation Number"><input name="confirmation" className="input w-36" /></Field>
          <Field label="Change in Tax ($)" hint="Minus for less."><input name="change" className="input w-28" placeholder="0.00" /></Field>
          <Field label="Proof"><FileInput /></Field>
          <Save label="Save Amended Return" />
        </form>
      </details>
    </div>
  );
}

/** Books Spec P2-33: purchases with no sales tax paid and the estimated use tax (only when set up). */
async function UseTax({ from, to }: { from: string; to: string }) {
  const u = await (await import("@/lib/books-use-tax")).useTaxFor(from, to);
  if (!u) return null;
  return (
    <div className="mt-3" data-use-tax>
      <p className="text-sm font-bold">Use Tax: {money(u.useTaxCents)} estimated on {money(u.totalCents)} of purchases with no sales tax ({u.ratePct}%). The accountant decides what goes on the return.</p>
      {u.rows.length > 0 && <Table head={["Date", "Vendor", "Category", "Amount", "Use Tax"]} empty="" minWidth={520} rows={u.rows.map((r) => [r.date, r.vendor, r.category, money(r.cents), money(r.useTaxCents)])} />}
    </div>
  );
}

/** Books Spec P2-30, P2-35: what to check before filing a period (read only). */
async function TaxChecklist({ from, to, label, note }: { from: string; to: string; label: string; note: string | null }) {
  const TC = await import("@/lib/books-tax-checklist");
  const items = await TC.preFilingChecklist(from, to);
  const rc = await TC.returnCheck(from, to, label); // Books Spec P2-29
  return (
    <div className="mb-3 rounded-xl bg-bg p-3 text-sm" data-tax-checklist>
      <p className="font-bold">Before Filing</p>
      {note && <p className="font-bold text-[#C83A2F]" data-no-sales>{note}</p>}
      <ul className="mt-1 space-y-0.5">
        {items.map((x) => (
          <li key={x.key} className={x.ok ? "" : "font-bold text-[#C83A2F]"}>{x.ok && !x.count ? "Done: " : x.ok ? "Check: " : "Fix: "}{x.label} ({x.count})</li>
        ))}
      </ul>
      <p className="mt-2 font-bold">Return Against the Books</p>
      <ul className="mt-1 space-y-0.5" data-return-check>
        <li>Sales tax on the return: {money(rc.returnTaxCents)}</li>
        <li>Sales tax in the books in these dates (after {money(rc.refundTaxCents)} refunded): {money(rc.booksTaxCents)}</li>
        <li className={rc.differenceCents ? "font-bold text-[#C83A2F]" : ""}>Difference: {money(rc.differenceCents)}{rc.differenceCents ? " (check the tax basis in Books Options and the entries in these dates)" : ""}</li>
        {rc.useTaxCents !== null && <li>Use tax to add: {money(rc.useTaxCents)}</li>}
        <li>Paid for this period: {money(rc.paidCents)}; left to pay: {money(rc.leftToPayCents)}</li>
        <li>Sales tax owed in the books on {to} (every period): {money(rc.payableAtEndCents)}</li>
      </ul>
    </div>
  );
}

async function Tax({ year }: { year: number }) {
  const periods = salesTaxPeriods(year, salesTaxFrequency((await getSettings()) as unknown as Record<string, unknown>));
  const sums = await Promise.all(periods.map((p) => salesTaxSummary(p.from, p.to)));
  // Books deep check B-31 (Dec 3, 2026): paid for each period, still owed, and filed
  const TF = await import("@/lib/books-tax-filings");
  const owed = await TF.taxOwedByPeriod(periods);
  const today = todayISO();
  const toLock = await Promise.all(periods.map((p, i) => (owed[i].filing ? TF.monthsToLock(p, today) : Promise.resolve([] as string[]))));
  const TC = await import("@/lib/books-tax-checklist"); // Books Spec P2-30, P2-35
  const checklist = await TC.taxChecklistOn();
  const taxDetails = await (await import("@/lib/books-tax-amend")).taxDetailsOn(); // Books Spec P2-31, P2-34
  return (
    <>
      <Steps steps={["Choose the year and press Show.", "Each quarter shows taxable sales, tax exempt sales and the sales tax collected, by county.", "Before the due date, open Printable filing summary and use those numbers to file on NY Business Online Services.", "Tax exempt sales need the customer's certificate on file."]} />
      <form className="mb-4 flex items-end gap-3" method="get">
        <input type="hidden" name="tab" value="tax" />
        <Field label="Year"><input name="year" type="number" defaultValue={year} className="input w-28" /></Field>
        <button className="btn-dark">Show</button>
      </form>
      <UnplacedTowns year={year} />
      <TaxExemptList year={year} />

      {periods.map((p, i) => (
        <Card key={p.from} title={`NY sales tax: ${p.label}`} note={`${p.kind === "annual" ? "Annual" : p.kind === "monthly" ? "Part-quarterly (monthly)" : "Quarterly"} return due ${p.due}. Amounts below are what the books show; the return itself is filed on NY Business Online Services.${sums[i].basis === "rental" ? " Counted by the rental date (the delivery day of each booking)." : ""}`}>
          <div className="mb-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Stat label="Taxable Sales" value={money(sums[i].taxableCents)} />
            <Stat label="Tax-Exempt Sales" value={money(sums[i].exemptCents)} />
            <Stat label="Sales Tax Collected" value={money(sums[i].taxCents)} />
            <Stat label="Tax Paid for This Period" value={money(owed[i].paidCents)} />
            <Stat label="Still Owed" value={money(owed[i].owedCents)} />
          </div>
          <div className="mb-3" data-tax-filed={owed[i].filing ? "yes" : "no"}>
            {owed[i].filing ? (
              <div className="text-sm">
                <span className="mr-2 rounded bg-[#1F7A3D] px-2 py-0.5 text-xs font-bold text-white">Filed</span>
                Filed on {owed[i].filing!.filedOn}
                {owed[i].filing!.confirmation ? `, confirmation ${owed[i].filing!.confirmation}` : ""}, paid {money(owed[i].filing!.amountCents)}.
                {taxDetails && <FilingExtras period={p.label} />}
                {toLock[i].length > 0 && (
                  <span className="ml-2 inline-flex flex-wrap gap-2">
                    {toLock[i].map((m) => (
                      <form key={m} action={A.lockMonthAction} className="inline">
                        <input type="hidden" name="month" value={m} />
                        <button className="text-xs font-bold text-navy underline">Lock {m}</button>
                      </form>
                    ))}
                  </span>
                )}
              </div>
            ) : p.to < today ? (
              <>
              {checklist && <TaxChecklist from={p.from} to={p.to} label={p.label} note={TC.noSalesNote(sums[i].taxableCents, sums[i].exemptCents, sums[i].taxCents)} />}
              <form action={A.markTaxFiledAction} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="period" value={p.label} />
                <input type="hidden" name="year" value={year} />
                <Field label="Date Filed"><input type="date" name="filedOn" className="input" defaultValue={today} required /></Field>
                <Field label="Confirmation Number"><input name="confirmation" className="input w-40" /></Field>
                <Field label="Amount Paid ($)"><input name="amount" inputMode="decimal" className="input w-28" defaultValue={owed[i].owedCents > 0 ? (owed[i].owedCents / 100).toFixed(2) : "0.00"} /></Field>
                <button className="btn-dark">Mark as Filed and Paid</button>
              </form>
              </>
            ) : null}
          </div>
          <Table head={["County", "Taxable Sales", "Tax-Exempt Sales", "Non-Taxable Sales", "Tax Collected"]} empty="No sales in this period." rows={sums[i].rows.map((r) => [r.county, money(r.taxableCents), money(r.exemptCents), money(r.nonTaxableCents), money(r.taxCents)])} />
          {sums[i].nonTaxable.length > 0 && <p className="mt-2 text-sm text-muted" data-non-taxable>Non-taxable sales are bookings with no sales tax that are not tax exempt: {[...new Set(sums[i].nonTaxable.map((n) => n.reason))].join("; ")}.</p>}
          <a className="mt-3 inline-block text-sm font-bold text-navy underline" href={`/admin/bookkeeping/print?report=sales-tax&from=${p.from}&to=${p.to}`} target="_blank">Printable Filing Summary</a>
          <UseTax from={p.from} to={p.to} />
        </Card>
      ))}
    </>
  );
}

async function Equipment({ year }: { year: number }) {
  const products = await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).orderBy(asc(schema.products.name));
  const all = await entriesBetween("2000-01-01", todayISO());
  const profit = await incomeByItem(all);
  const dep = await depreciation(year);
  // Deep check Nov 30 17:58 D10: in the current year "Depreciation so far" and "Value now" are as of this month (they
  // showed the Dec 31 figures); "Depreciation {year}" stays the whole year for the accountant
  const today = todayISO();
  const nowDep = Number(today.slice(0, 4)) === year ? new Map((await depreciation(year, Number(today.slice(5, 7)))).map((q) => [q.id, q])) : null;
  const detailsOn = (await (await import("@/lib/books-options")).booksOptionNow("booksEquipmentDetails")) === "on"; // Books Spec P4-1, P4-19
  const CONDITIONS = await (await import("@/lib/books-equipment")).conditionList(); // the Owner's list, or today's five
  const PB = await import("@/lib/books-payback"); // Books Spec P4-5
  const firstBought = new Map<number, string>();
  for (const q of dep) if (q.productId && (!firstBought.has(q.productId) || q.purchaseDate < firstBought.get(q.productId)!)) firstBought.set(q.productId, q.purchaseDate);
  const paybackRows = (await PB.paybackOn()) ? PB.payback(profit, firstBought, today) : null;
  return (
    <>
      <Steps steps={["When you buy a rental item or other equipment (trailer, blower), add it under Add equipment.", "Choose the rental item from the list, or type a name for other equipment.", "Repairs are not entered here: enter them as an expense and choose the item.", "Profit per item and the Depreciation list update by themselves; give the list to the accountant."]} />
      <Card title="Add Equipment" note="Each rental item's purchase cost and date. Repairs are expenses with the item chosen.">
        <form action={A.addEquipmentAction} className="space-y-3">
          <Grid>
            <Field label="Rental Item">
              <select aria-label="Product" name="productId" className="input" defaultValue="">
                <option value="">Other Equipment (Type the Name)</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Name (Other Equipment)" hint="Only when it is not a rental item."><input name="name" className="input" placeholder="e.g. Delivery trailer" /></Field>
            <Field label="Purchase Date"><input type="date" name="purchaseDate" className="input" required /></Field>
            <Field label="Cost per Unit ($)" hint="The price of one, before tax."><input name="cost" inputMode="decimal" className="input" required /></Field>
            <Field label="Quantity"><input name="qty" type="number" min={1} defaultValue={1} className="input" /></Field>
            <Field label="Years to Depreciate" hint="Ask the accountant; 5 is common."><input name="lifeYears" type="number" min={1} defaultValue={5} className="input" /></Field>
            <Field label="Notes" wide><input name="notes" className="input" /></Field>
          </Grid>
          <Save />
        </form>
      </Card>
      {detailsOn && dep.some((q) => !q.disposedOn) && (
        <Card title="Equipment Details" note="Asset tag, category, serial number, condition and where it is kept can change any time. The in-service date and salvage value change depreciation, so they stay as they are once the purchase month is locked.">
          <div className="space-y-4" data-equipment-details>
            {dep
              .filter((q) => !q.disposedOn)
              .map((q) => (
                <form key={q.id} action={A.equipmentDetailsAction} className="space-y-2 border-b border-line pb-4">
                  <input type="hidden" name="id" value={q.id} />
                  <div className="font-bold">
                    {q.name} (bought {q.purchaseDate}, {money(q.costCents)} each)
                  </div>
                  <Grid>
                    <Field label="Asset Tag"><input name="assetTag" defaultValue={q.assetTag ?? ""} className="input" /></Field>
                    <Field label="Category"><input name="category" defaultValue={q.category ?? ""} className="input" /></Field>
                    <Field label="Serial Number"><input name="serial" defaultValue={q.serial ?? ""} className="input" /></Field>
                    <Field label="Condition">
                      <select aria-label="Condition" name="condition" defaultValue={q.condition ?? ""} className="input">
                        <option value="">—</option>
                        {[...CONDITIONS, ...(q.condition && !CONDITIONS.includes(q.condition) ? [q.condition] : [])].map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </Field>
                    <Field label="Kept At"><input name="location" defaultValue={q.location ?? ""} className="input" /></Field>
                    <Field label="In-Service Date"><input type="date" name="inServiceDate" defaultValue={q.inServiceDate ?? ""} className="input" /></Field>
                    <Field label="Salvage Value per Unit ($)"><input name="salvage" inputMode="decimal" defaultValue={q.salvageCents != null ? (q.salvageCents / 100).toFixed(2) : ""} className="input" /></Field>
                  </Grid>
                  <Save />
                </form>
              ))}
          </div>
        </Card>
      )}
      {paybackRows && (
        <Card title="Item Payback" note={PB.PAYBACK_ASSUMPTIONS}>
          <div data-payback>
            <Table
              head={["Item", "Purchase Cost", "Income Less Repairs", "Months Since Bought", "Average per Month", "Paid Back", "Months to Go"]}
              empty="No rental items with a purchase cost yet."
              minWidth={860}
              rows={paybackRows.map((r) => [r.name, money(r.costCents), money(r.netCents), r.months, money(r.perMonthCents), `${r.paidBackPct}%`, r.monthsToGo === null ? "Not at this rate" : r.monthsToGo === 0 ? "Paid back" : r.monthsToGo])}
            />
          </div>
        </Card>
      )}
      <Card title="Profit per Item (All Time)">
        <Table head={["Item", "Times Rented", "List Price Total", "Second Day (50% Off)", "Discounts Given", "Income", "Repairs", "Purchase Cost", "Profit"]} empty="No rentals yet." rows={profit.map((r) => [r.name, r.rentals, money(r.listCents), money(r.secondDayCents), money(r.discountCents), money(r.incomeCents), money(r.repairsCents), money(r.costCents), <b>{money(r.profitCents)}</b>])} />
      </Card>
      <Card title={`Depreciation list ${year} (for the accountant)`} note="Straight-line, by month of purchase. Your accountant chooses the actual tax method.">
        <Table
          head={["Item", "Purchased", "Quantity", "Cost", "Years", `Depreciation ${year}`, "Depreciation so Far", "Value Now", "Sold or Thrown Away"]}
          empty="No equipment entered yet."
          rows={dep.map((q) => [
            q.name,
            q.purchaseDate,
            q.qty,
            money(q.totalCostCents),
            q.lifeYears,
            money(q.thisYearCents),
            money((nowDep?.get(q.id) ?? q).accumulatedCents), money((nowDep?.get(q.id) ?? q).bookValueCents),
            // Books deep check B-44: sold or thrown away (once); the gain or loss in that year's list
            q.disposedOn ? (
              `${q.disposedOn}, ${money(q.disposedCents ?? 0)}${q.gainLossCents != null ? ` (${q.gainLossCents >= 0 ? "gain" : "loss"} ${money(Math.abs(q.gainLossCents))})` : ""}`
            ) : (
              <form key="d" action={A.disposeEquipmentAction} className="flex flex-wrap gap-1">
                <input type="hidden" name="id" value={q.id} />
                <input type="date" name="disposedOn" aria-label="Date sold or thrown away" className="input py-1 text-xs" required />
                <input name="amount" inputMode="decimal" placeholder="Amount (0 if thrown away)" aria-label="Amount received" className="input w-28 py-1 text-xs" />
                <button className="text-xs font-bold text-navy underline">Save</button>
              </form>
            ),
          ])}
        />
      </Card>
    </>
  );
}

async function People({ year }: { year: number }) {
  const people = await people1099(year);
  const R9 = await import("@/lib/books-1099-review"); // Books Spec P2-48, P2-50, P2-51
  const review = (await R9.reviewOn()) ? await R9.review1099(year) : null;
  const { methodLabel } = await import("@/lib/books-reports");
  const WR = await import("@/lib/books-worker-records"); // Books Spec P2-55: the Owner only
  const workers = (await WR.workerRecordsOn()) && (await (await import("@/lib/auth")).currentStaff())?.role === "owner" ? await WR.workerRecords(year) : null;
  const staff = await db.select({ name: schema.adminUsers.name }).from(schema.adminUsers).where(eq(schema.adminUsers.active, true));
  return (
    <>
      <Steps steps={["Each time you pay a worker, fill in Pay a staff member or contractor and press Save entry.", "Use the same spelling of the name every time, so the yearly total is right.", "At the end of the year, the list shows who needs a 1099 form.", "Give that list to the accountant."]} />
      <Card title="Pay a Staff Member or Contractor">
        <form action={A.addEntryAction} className="space-y-3">
          <input type="hidden" name="tab" value="people" />
          <input type="hidden" name="kind" value="contractor" />
          <Grid>
            <Field label="Person" hint="Start typing to pick a staff member.">
              <input name="personName" list="book-people" className="input" required />
              <datalist id="book-people">{staff.map((s) => <option key={s.name} value={s.name} />)}</datalist>
            </Field>
            <Field label="Date"><input type="date" name="date" defaultValue={todayISO()} className="input" /></Field>
            <Field label="Amount ($)"><input name="amount" inputMode="decimal" className="input" required /></Field>
            <Field label="Payment Method"><MethodSelect /></Field>
            <Field label="Check Number"><input name="checkNo" className="input" /></Field>
            <Field label="Notes" wide><input name="notes" className="input" /></Field>
          </Grid>
          <Save />
        </form>
      </Card>
      <Card title={`${year} totals per person`} note={`1099-NEC is generally needed for a person paid $${(threshold1099For(year, (await getSettings()) as unknown as Record<string, unknown>) / 100).toLocaleString()} or more in the year (confirm with your accountant).`}>
        <form className="mb-3 flex items-end gap-3" method="get"><input type="hidden" name="tab" value="people" /><Field label="Year"><input name="year" type="number" defaultValue={year} className="input w-28" /></Field><button className="btn-dark">Show</button></form>
        <Table head={["Person", "Number of Payments", "Total Paid", "1099 Form Needed?"]} empty="No payments this year." rows={people.map((p) => [p.name, p.payments, money(p.cents), p.needs1099 ? <b>Yes</b> : "No"])} />
      </Card>
      {workers && (
        <Card title={`${year} Worker Records`} note="Only the Owner sees this. Hours are from the Task Manager, each at the rate it was logged at. Logged time never becomes pay by itself: you decide what to pay and record it above.">
          <div data-worker-records>
            <Table
              head={["Staff Member", "Hourly Rate", "Hours Logged", "Logged Time at the Rate", "Paid This Year", "Last Payment", "Paid By"]}
              empty="No staff with a rate, logged time or payments this year."
              minWidth={900}
              rows={workers.map((w) => [
                w.name,
                w.rateCents !== null ? money(w.rateCents) : "—",
                (w.minutes / 60).toFixed(2),
                money(w.loggedValueCents),
                money(w.paidCents),
                w.lastPaid ?? "—",
                w.methods.map((m) => methodLabel({ method: m, notes: null })).join(", ") || "—",
              ])}
            />
          </div>
        </Card>
      )}
      {review && (
        <Card title={`${year} 1099 Review`} note="Card payments are reported by the card company, so they are not counted for the 1099-NEC. W-9 dates and business types come from the vendor records in Books Records. Give this to the accountant; nothing is filed from here.">
          <div data-review-1099>
            <Table
              head={["Person", "Total Paid", "By Way of Paying", "Paid by Card", "Counts for the 1099", "1099 Form Needed?", "W-9 on File", "Check"]}
              empty="No payments this year."
              minWidth={1000}
              rows={review.map((r) => [
                r.name,
                money(r.totalCents),
                Object.entries(r.byMethod).map(([m, c]) => `${methodLabel({ method: m, notes: null })} ${money(c)}`).join(", "),
                money(r.cardCents),
                money(r.reportableCents),
                r.needs1099 ? <b key="y">Yes</b> : "No",
                r.w9 ?? "—",
                r.checks.length ? <span key="c" className="font-bold text-[#C83A2F]">{r.checks.join("; ")}</span> : "—",
              ])}
            />
          </div>
        </Card>
      )}
    </>
  );
}

async function Mileage({ from, to }: { from: string; to: string }) {
  const m = await mileageSummary(from, to);
  const vc = await (await import("@/lib/books-vehicle-cost")).vehicleCostPerMile(from, to); // Books Spec P4-11
  return (
    <>
      {vc && (
        <Card title="Vehicle Cost per Mile" note={`From ${from} to ${to}: the vehicle expenses (each once, corrections included) over the miles in the log. For taxes the accountant uses either the actual costs or the mileage rate, never both.`}>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3" data-vehicle-cost>
            <Stat label="Vehicle Expenses" value={money(vc.costCents)} />
            <Stat label="Miles Logged" value={vc.miles.toFixed(1)} />
            <Stat label="Cost per Mile" value={vc.perMileCents === null ? "—" : money(vc.perMileCents)} />
          </div>
          {vc.byCategory.length > 0 && <p className="mt-2 text-sm text-muted">{vc.byCategory.map((c) => `${c.category} ${money(c.cents)}`).join(", ")}</p>}
        </Card>
      )}
      <Steps steps={["After each delivery or business drive, fill in Log a trip and press Save entry.", "Miles can have a decimal, for example 12.5.", "Pick dates below to see the total miles per vehicle.", "Wrong trip? Type the reason and press Fix."]} />
      <Card title="Log a Trip">
        <form action={A.addMileageAction} className="space-y-3">
          <Grid>
            <Field label="Date"><input type="date" name="tripDate" defaultValue={todayISO()} className="input" /></Field>
            <Field label="Miles" hint="Round trip, for example 12.5."><input name="miles" inputMode="decimal" className="input" required /></Field>
            <Field label="Vehicle" hint="Use the same name each time, for example Van 1."><input name="vehicle" className="input" /></Field>
            <Field label="Driver"><input name="driver" className="input" /></Field>
            <Field label="Purpose" hint="Delivery, pickup, buying supplies."><input name="purpose" defaultValue="Delivery" className="input" /></Field>
            <Field label="Booking Number" hint="Optional, for example 1234."><input name="orderId" inputMode="numeric" className="input" /></Field>
            <Field label="Notes" wide><input name="notes" className="input" /></Field>
          </Grid>
          <Save />
        </form>
      </Card>
      <RangeForm tab="mileage" from={from} to={to} />
      <Card title={`Trips: ${(m.totalTenths / 10).toLocaleString()} miles`} note={m.byVehicle.map((v) => `${v.vehicle}: ${(v.tenths / 10).toLocaleString()} mi`).join(" · ") || undefined}>
        <Table
          head={["Date", "Vehicle", "Driver", "Miles", "Purpose", "Booking", "Fix a Mistake"]}
          empty="No trips in this range."
          rows={m.trips.map((t) => [
            t.tripDate,
            t.vehicle ?? "—",
            t.driver ?? "—",
            (t.milesTenths / 10).toFixed(1),
            <>{t.purpose}{t.notes ? <span className="text-muted"> · {t.notes}</span> : null}</>,
            t.orderId ? <Link className="text-navy underline" href={orderPath(t.orderId)}>Booking Number {orderNumber(t.orderId)}</Link> : "—",
            t.correctsId ? "" : <form action={A.reverseMileageAction} className="flex gap-1"><input type="hidden" name="id" value={t.id} /><input name="reason" placeholder="Reason for the fix" aria-label="Reason for the fix" className="input w-36 py-1 text-xs" /><button className="text-xs font-bold text-[#C83A2F]">Fix</button></form>,
          ])}
        />
      </Card>
    </>
  );
}

async function Reports({ from, to, group }: { from: string; to: string; group: "month" | "quarter" | "year" }) {
  const entries = await entriesBetween(from, to);
  const monthEnd = await (await import("@/lib/books-year-end")).monthEndOn(); // Books Spec P5-5
  const rows = pnl(entries, group, await fiscalStart());
  const cats = [...new Set(rows.flatMap((r) => Object.keys(r.expenses)))].sort();
  const flow = cashFlow(entries);
  const byCat = expensesByCategory(entries);
  const byCh = await incomeByChannel(entries);
  const D4 = await import("@/lib/books-dec4"); // Books #4 and #5 (Dec 4, 2026): off to start
  const byItem = D4.orderItems(await incomeByItem(entries), await D4.byItemOrder());
  const itemCats = (await D4.itemCostsByCategoryOn()) ? [...new Set(byItem.flatMap((r) => Object.keys(r.costsByCategory)))].sort() : [];
  // Books deep check B-30 (Dec 3, 2026): income by category, the same spread as Income by Item
  const byCategory = await (await import("@/lib/books-reports")).incomeByCategory(entries, group, await fiscalStart());
  // Books deep check B-32 (Dec 3, 2026): money received by method, by day (or month or year), refunds minus
  const byMethod = paymentsByMethod(entries, group === "year" ? "year" : group === "quarter" ? "month" : "day");
  // Deep check Nov 30 15:00 C16: a past period shows the invoices open on its last day, as the balance sheet does
  const ar = await receivablesAging(to, to < todayISO() ? to : undefined);
  const q = (r: string, f = "xlsx") => `/api/admin/books/export?report=${r}&from=${from}&to=${to}&group=${group}&format=${f}`;
  return (
    <>
      <Steps steps={["Pick the period, choose Group by (month, quarter or year) and press Show these dates.", "Read Profit and loss: income, each expense, and net profit for each period.", "Under Download, get any report in Excel or CSV, or press Print to save it as a PDF.", "For the accountant: QuickBooks Online CSV or QuickBooks Desktop IIF has every entry."]} />
      <RangeForm
        tab="reports"
        from={from}
        to={to}
        group={group}
        extra={
          <Field label="Group By" hint="How to split the rows.">
            <select aria-label="Group By" name="group" defaultValue={group} className="input"><option value="month">Month</option><option value="quarter">Quarter</option><option value="year">Year</option></select>
          </Field>
        }
      />
      {/* item 71, Bookkeeping part (Dec 2, 2026): the Owner's own reports */}
      <OwnBookReports from={from} to={to} group={group} />
      <Card title="Download" note="Excel and CSV for every report; QuickBooks Online (bank-transactions CSV) and QuickBooks Desktop (IIF) for all entries; printable pages to save as PDF.">
        <Table
          head={["Report", "Excel", "CSV (Spreadsheet)", "Print or Save as PDF"]}
          empty=""
          minWidth={560}
          rows={[
            ...BOOK_REPORTS.map((r) => [BOOK_REPORT_LABEL[r], <a className="text-navy underline" href={q(r)}>Excel</a>, <a className="text-navy underline" href={q(r, "csv")}>CSV</a>, <a className="text-navy underline" href={`/admin/bookkeeping/print?report=${r}&from=${from}&to=${to}&group=${group}`} target="_blank">Print</a>]),
            // Books deep check B-42: the accountant's year-end package (the year of the end date chosen)
            ["Year-End Package for the Accountant", <a key="y" className="text-navy underline" href={`/api/admin/books/year-end?year=${to.slice(0, 4)}`} data-year-end>Download Year-End Package {to.slice(0, 4)} (Zip)</a>, "", ""],
            ...(monthEnd ? [["Month-End Package for the Accountant", <a key="m" className="text-navy underline" href={`/api/admin/books/month-end?month=${to.slice(0, 7)}`} data-month-end>Download Month-End Package {to.slice(0, 7)} (Zip)</a>, "", ""]] : []),
            ["QuickBooks", <a className="text-navy underline" href={q("ledger", "qbo")}>QuickBooks Online CSV</a>, <a className="text-navy underline" href={q("ledger", "iif")}>QuickBooks Desktop IIF</a>, <a className="text-navy underline" href={q("ledger", "qbj")}>QuickBooks Online Journal (Excel)</a>],
          ]}
        />
      </Card>
      <AccountingSyncPreview from={from} to={to} />
      <ByLocation from={from} to={to} />
      <BalanceSheetCard to={to} />
      <Card title="Profit and Loss">
        <Table
          head={["Period", "Income", ...cats, "Card Processing Fees", "Staff and Contractors", "Total Expenses", "Net Profit", "Sales Tax Collected"]}
          empty="No entries in this range."
          minWidth={800}
          rows={rows.map((r) => [r.period, money(r.totalIncome), ...cats.map((c) => money(r.expenses[c] ?? 0)), money(r.processorFees), money(r.contractors), money(r.totalExpenses), <b>{money(r.net)}</b>, money(r.taxCollected)])}
        />
      </Card>
      <Card title="Payments by Method" note="Money received on each day by how it was paid (each payment by its own method), refunds as minus. Payments Received under Download lists each one.">
        <div data-payments-by-method>
          <Table head={["Period", ...byMethod.methods, "Refunds", "Net"]} empty="No payments in this range." minWidth={560} rows={byMethod.rows.map((r) => [r.period, ...byMethod.methods.map((m) => money(r.byMethod[m] ?? 0)), money(r.refundsCents), <b key="n">{money(r.netCents)}</b>])} />
        </div>
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Cash Flow" note="Press a month to see its entries."><Table head={["Month", "Money In", "Money Out", "Difference", "Running Total"]} empty="—" minWidth={420} rows={flow.map((r) => [<a key="m" className="text-navy underline" data-drill href={`/admin/bookkeeping?tab=ledger&from=${r.month === from.slice(0, 7) ? from : `${r.month}-01`}&to=${lastDayOfMonth(r.month) > to ? to : lastDayOfMonth(r.month)}`}>{r.month}</a>, money(r.moneyIn), money(r.moneyOut), money(r.net), money(r.running)])} /></Card>
        <Card title="Expenses by Category" note="Press an amount to see its entries."><Table head={["Category", "Amount"]} empty="—" minWidth={300} rows={byCat.map((r) => [r.category, <a key="d" className="text-navy underline" data-drill href={`/admin/bookkeeping?tab=ledger&from=${from}&to=${to}&expcat=${encodeURIComponent(r.category)}`}>{money(r.cents)}</a>])} /></Card>
        <Card title="Income by Channel" note="The website has no online booking; payments for phone bookings made on the website's pay page count under Phone line.">
          <Table head={["Channel", "Income"]} empty="—" minWidth={300} rows={byCh.map((r) => [r.channel, money(r.cents)])} />
        </Card>
        <Card title="Receivables Aging" note="Open invoices customers still owe."><Table head={["Invoice", "Customer", "Still Owed", "How Late"]} empty="Nothing owed." minWidth={400} rows={ar.map((i) => [<a key="i" className="text-navy underline" href={`/admin/bookkeeping/invoice/${i.id}`}>Invoice {i.id}</a>, i.customerName, money(i.balanceCents), agingName(i.bucket)])} /></Card>
      </div>
      <Card title="Income by Category" note="Rentals by category (what customers really paid, spread over the items as in Income by Item), services and delivery. Adds up to the rental, delivery and services income in Profit and Loss.">
        <div data-income-by-category>
          <Table head={["Category", ...byCategory.periods, "Total"]} empty="No booking income in this range." minWidth={560} rows={[...byCategory.rows.map((r) => [r.name, ...byCategory.periods.map((p) => money(r.byPeriod[p])), <b key="t">{money(r.totalCents)}</b>]), ...(byCategory.rows.length ? [[<b key="l">Total</b>, ...byCategory.periods.map((p) => money(byCategory.rows.reduce((t, r) => t + r.byPeriod[p], 0))), <b key="t">{money(byCategory.totalCents)}</b>]] : [])]} />
        </div>
      </Card>
      <Card title="Income by Item" note="What customers really paid for each rental item (after offers and discounts, with the second day), minus repairs, in this period."><Table head={["Item", "Times Rented", "List Price Total", "Second Day (50% Off)", "Discounts Given", "Income", "Repairs", ...itemCats.map((c) => `Costs: ${titleCase(c)}`), "Profit"]} empty="—" rows={byItem.map((r) => [r.name, r.rentals, money(r.listCents), money(r.secondDayCents), money(r.discountCents), money(r.incomeCents), money(r.repairsCents), ...itemCats.map((c) => money(r.costsByCategory[c] ?? 0)), money(r.profitCents)])} /></Card>
    </>
  );
}

/**
 * Books deep check B-32 (Dec 3, 2026): Money in, Payments: money received by method for each day, week, month or year
 * (each payment by its own method; refunds as minus), from the entries, with the download.
 */
async function PaymentsTab({ from, to, group }: { from: string; to: string; group: "day" | "week" | "month" | "year" }) {
  const entries = await entriesBetween(from, to);
  const b = paymentsByMethod(entries, group);
  const sum = (f: (r: (typeof b.rows)[number]) => number) => b.rows.reduce((t, r) => t + f(r), 0);
  const dl = (f: string) => `/api/admin/books/export?report=by-method&from=${from}&to=${to}&group=${group}&format=${f}`;
  return (
    <>
      <RangeForm
        tab="payments"
        from={from}
        to={to}
        group={group}
        extra={
          <Field label="Group By">
            <select aria-label="Group By" name="group" defaultValue={group} className="input"><option value="day">Day</option><option value="week">Week</option><option value="month">Month</option><option value="year">Year</option></select>
          </Field>
        }
      />
      <BankDeposits />
      <CashCount />
      <CashByStaff />
      <Card title="Payments by Method" note="Money received by how it was paid, refunds as minus. Net is what came in after refunds.">
        <div data-payments-tab>
          <Table
            head={["Period", ...b.methods, "Refunds", "Net"]}
            empty="No payments in this range."
            minWidth={560}
            rows={[
              ...b.rows.map((r) => [r.period, ...b.methods.map((m) => money(r.byMethod[m] ?? 0)), money(r.refundsCents), <b key="n">{money(r.netCents)}</b>]),
              ...(b.rows.length ? [[<b key="t">Total</b>, ...b.methods.map((m) => <b key={m}>{money(sum((r) => r.byMethod[m] ?? 0))}</b>), <b key="r">{money(sum((r) => r.refundsCents))}</b>, <b key="n">{money(sum((r) => r.netCents))}</b>]] : []),
            ]}
          />
        </div>
        <p className="mt-3 text-sm">
          Download: <a className="text-navy underline" href={dl("xlsx")}>Excel</a> · <a className="text-navy underline" href={dl("csv")}>CSV</a> · <a className="text-navy underline" href={`/api/admin/books/export?report=payments-received&from=${from}&to=${to}&format=xlsx`}>Each Payment (Excel)</a>
        </p>
      </Card>
    </>
  );
}

/** Books deep check B-34 and B-35 (Dec 3, 2026): Money out, Refunds: chargebacks, and every refund and void. */
async function RefundsTab({ from, to }: { from: string; to: string }) {
  const C = await import("@/lib/books-chargebacks");
  const { refundsReport } = await import("@/lib/books-reports");
  const list = await C.listChargebacks();
  const K = await import("@/lib/books-chargeback-cases"); // Books Spec P2-20
  const evidence = await K.evidenceList(); // the Owner's checklist (Books Options), or today's six
  const cases = (await K.casesOn()) ? await K.casesFor(list.map((c) => c.id)) : null;
  const rows = await refundsReport(await entriesBetween(from, to));
  const provider = (p: string) => (p === "sola" ? "Sola" : p === "stripe" ? "Stripe" : "Other");
  return (
    <>
      <RefundRequests />
      <Card title="Add a Chargeback" note="When a customer disputes a card payment with their bank. Open and Won book nothing; Lost books the money taken back (and the fee) as money out, once. Stripe disputes are added by themselves.">
        <form action={A.addChargebackAction} className="space-y-3">
          <Grid>
            <Field label="Card Company"><select aria-label="Card Company" name="provider" className="input" defaultValue="sola"><option value="sola">Sola</option><option value="stripe">Stripe</option><option value="other">Other</option></select></Field>
            <Field label="Booking Number"><input name="orderId" className="input" inputMode="numeric" /></Field>
            <Field label="Amount Taken Back ($)"><input name="amount" inputMode="decimal" className="input" required /></Field>
            <Field label="Chargeback Fee ($)"><input name="fee" inputMode="decimal" className="input" /></Field>
            <Field label="Date"><input type="date" name="date" defaultValue={todayISO()} className="input" /></Field>
            <Field label="Status"><select aria-label="Status" name="status" className="input" defaultValue="open"><option value="open">Open</option><option value="won">Won</option><option value="lost">Lost</option></select></Field>
            <Field label="Reason" wide><input name="reason" className="input" /></Field>
          </Grid>
          <Save />
        </form>
      </Card>
      {cases && list.some((c) => c.status === "open") && (
        <Card title="Chargeback Cases" note="The card company's deadline for proof, the proof you have, and the day it was sent. Send the proof on the card company's site; nothing is sent from here.">
          <div className="space-y-4" data-chargeback-cases>
            {list
              .filter((c) => c.status === "open")
              .map((c) => {
                const k = cases.get(c.id);
                return (
                  <form key={c.id} action={A.saveChargebackCaseAction} className="space-y-2 border-b border-line pb-4">
                    <input type="hidden" name="id" value={c.id} />
                    <div className="font-bold">
                      Chargeback {c.id}: {money(c.amountCents)} on {c.disputeDate}
                      {c.orderId ? `, Booking Number ${orderNumber(c.orderId)}` : ""}
                    </div>
                    <Grid>
                      <Field label="Deadline for Proof"><input type="date" name="deadline" defaultValue={k?.deadline ?? ""} className="input" /></Field>
                      <Field label="Proof Sent On"><input type="date" name="submitted" defaultValue={k?.submittedOn ?? ""} className="input" /></Field>
                    </Grid>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                      {evidence.map(([v, label]) => (
                        <label key={v} className="flex items-center gap-1">
                          <input type="checkbox" name="have" value={v} defaultChecked={k?.have.includes(v) ?? false} /> {label}
                        </label>
                      ))}
                    </div>
                    <Field label="Note" wide><input name="note" defaultValue={k?.note ?? ""} className="input" /></Field>
                    <Save />
                  </form>
                );
              })}
          </div>
        </Card>
      )}
      <Card title="Chargebacks">
        <div data-chargebacks>
          <Table
            head={["Date", "Card Company", "Booking", "Amount", "Fee", "Reason", "Status", "Change"]}
            empty="No chargebacks."
            minWidth={720}
            rows={list.map((c) => [
              c.disputeDate,
              provider(c.provider),
              c.orderId ? <Link key="o" className="text-navy underline" href={orderPath(c.orderId)}>Booking Number {orderNumber(c.orderId)}</Link> : "—",
              money(c.amountCents),
              money(c.feeCents),
              c.reason ?? "",
              <b key="s">{(C.CHARGEBACK_STATUS as Record<string, string>)[c.status] ?? c.status}{c.bookedAt ? " (booked)" : ""}</b>,
              c.bookedAt ? "" : (
                <form key="f" action={A.setChargebackStatusAction} className="flex gap-1">
                  <input type="hidden" name="id" value={c.id} />
                  <select aria-label="Status" name="status" defaultValue={c.status} className="input py-1 text-xs"><option value="open">Open</option><option value="won">Won</option><option value="lost">Lost</option></select>
                  <button className="text-xs font-bold text-navy underline">Save</button>
                </form>
              ),
            ])}
          />
        </div>
      </Card>
      <RangeForm tab="refunds" from={from} to={to} />
      <Card title="Refunds and Voids" note="Every refund, void, payment kept as a cancellation fee and lost chargeback in these dates, once each.">
        <div data-refunds-report>
          <Table
            head={["Date", "Type", "Booking", "Customer", "Amount", "Sales Tax Part", "Method", "Reason", "Who", "Final or Added Back"]}
            empty="No refunds in these dates."
            minWidth={900}
            rows={rows.map((r) => [r.date, r.type, r.orderId ? <Link key="o" className="text-navy underline" href={orderPath(r.orderId)}>{orderNumber(r.orderId)}</Link> : "—", r.customer ?? "", money(r.cents), money(r.taxCents), r.method, r.reason, r.who, r.balance])}
          />
        </div>
        <p className="mt-3 text-sm">Download: <a className="text-navy underline" href={`/api/admin/books/export?report=refunds&from=${from}&to=${to}&format=xlsx`}>Excel</a> · <a className="text-navy underline" href={`/api/admin/books/export?report=refunds&from=${from}&to=${to}&format=csv`}>CSV</a></p>
      </Card>
    </>
  );
}

/** Books deep check B-38 (Dec 3, 2026): Overview, expenses over the Owner's amount with no receipt (only when set). */
async function MissingReceipts() {
  const start = await fiscalStart();
  const from = datePresets(todayISO(), start).find((x) => x.key === "ytd")!.from;
  const m = await (await import("@/lib/books-reports")).missingReceipts(from);
  if (!m) return null;
  return (
    <Card title="Missing Receipts" note={`Expenses over ${money(m.overCents)} this year with no receipt file. Fix the entry and add the receipt, or keep the receipt with your papers.`}>
      <div data-missing-receipts>
        <Table head={["Date", "Category", "Paid To", "Amount"]} empty="Every expense over the amount has its receipt." minWidth={460} rows={m.rows.map((e) => [e.entryDate, e.category ?? "", e.party ?? e.personName ?? "", money(e.amountCents)])} />
      </div>
    </Card>
  );
}

/** Books deep check B-43 (Dec 3, 2026): the year-end close checklist (last year). */
async function CloseYear() {
  const Y = await import("@/lib/books-year-close");
  const year = Number(todayISO().slice(0, 4)) - 1;
  const st = await Y.yearCloseStatus(year);
  const steps = await Y.yearCloseSteps(); // the five, then the Owner's own (Books Options)
  const fact: Record<string, string> = {
    months: `${st.lockedMonths} of 12 locked now.`,
    bank: st.unmatchedBankLines ? `${st.unmatchedBankLines} line${st.unmatchedBankLines === 1 ? "" : "s"} of ${year} not matched.` : "All matched.",
    tax: `${st.taxFiled} of ${st.taxPeriods} marked filed (Sales tax tab).`,
    "1099": "Staff & 1099 tab.",
    opening: `Cash in the books on ${year}-12-31: ${money(st.closingCashCents)}. Opening balance set: ${st.nextOpening.date ? `${money(st.nextOpening.cents)} on ${st.nextOpening.date}` : "not set"}.`,
  };
  return (
    <Card title={`Close the Year ${year}`} note="Tick each step when it is done. When every step is ticked, Close the Year locks every month of the year; corrections are then dated in an open month.">
      {st.allLocked ? (
        <p className="text-sm font-bold text-[#1F7A3D]" data-year-closed>{year} is closed: all twelve months are locked.</p>
      ) : (
        <form action={A.closeYearAction} className="space-y-2" data-close-year>
          <input type="hidden" name="year" value={year} />
          {steps.map((x) => (
            <label key={x.key} className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="step" value={x.key} className="mt-1" />
              <span>{x.label}{x.own ? "" : "."} {fact[x.key] && <span className="text-muted">{fact[x.key]}</span>}</span>
            </label>
          ))}
          <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" name="confirm" value="yes" /> Yes, Close the Year</label>
          <Save label={`Close the Year ${year}`} />
        </form>
      )}
    </Card>
  );
}

/** Books deep check B-37 (Dec 3, 2026): each Stripe payout and Sola deposit against the bank. */
async function CardVsBank({ from, to }: { from: string; to: string }) {
  const rows = await (await import("@/lib/books-reports")).payoutReconciliation(from, to);
  return (
    <Card title="Card Money and the Bank" note="Each Stripe payout and Sola deposit: payments, refunds and fees (Sola fees are estimated from your Sola fee rate), what should reach the bank, and what the bank statement shows. Sola payment days with no bank line matched show as not matched.">
      <div data-card-vs-bank>
        <Table
          head={["Date", "Card Company", "Payout or Deposit", "Payments", "Refunds", "Fees", "Expected", "Bank Received", "Matched", "Difference"]}
          empty="No card payouts in these dates."
          minWidth={900}
          rows={rows.map((r) => [r.date, r.provider, r.ref, money(r.grossCents), money(r.refundsCents), `${money(r.feesCents)}${r.feesEstimated ? " (estimated)" : ""}`, money(r.expectedCents), r.bankCents == null ? "—" : money(r.bankCents), r.matched ? "Yes" : <b key="n" className="text-[#C83A2F]">No</b>, r.differenceCents == null ? "—" : money(r.differenceCents)])}
        />
      </div>
    </Card>
  );
}

/** Books deep check B-36 (Dec 3, 2026): Overview, money still to collect on bookings, by event date. */
/** BK-09: Reports, Orders Missing From the Books (only when chosen in Books Options); read only, or with Add to Books. */
async function MissingOrders({ sp }: { sp: Record<string, string | undefined> }) {
  const M = await import("@/lib/books-missing-orders");
  const mode = await M.missingOrdersMode();
  if (!mode.report) return null;
  const period = (sp.mperiod && sp.mperiod in M.MISSING_PERIODS ? sp.mperiod : "5w") as import("@/lib/books-missing-orders").MissingPeriod;
  const { from, to } = await M.missingPeriodRange(period, todayISO(), { from: sp.mfrom, to: sp.mto });
  const rows = await M.missingOrders(from, to);
  const { currentStaff } = await import("@/lib/auth");
  const owner = (await currentStaff())?.role === "owner";
  return (
    <Card title="Orders Missing From the Books" note={`Orders made from ${from} to ${to} whose money paid is not the money in the books. Cancelled orders and test customers are left out.${mode.weekly ? " The Owner also gets this list by email each week." : ""}`}>
      <form className="mb-3 flex flex-wrap items-end gap-2" data-missing-orders-period>
        <input type="hidden" name="tab" value="reports" />
        <Field label="Period">
          <select aria-label="Period" name="mperiod" defaultValue={period} className="input">
            {Object.entries(M.MISSING_PERIODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="From (Dates I Choose)"><input type="date" name="mfrom" defaultValue={sp.mfrom ?? ""} className="input" /></Field>
        <Field label="To (Dates I Choose)"><input type="date" name="mto" defaultValue={sp.mto ?? ""} className="input" /></Field>
        <button className="btn-dark">Show</button>
      </form>
      <div data-missing-orders>
        <Table
          head={["Made", "Booking", "Customer", "Paid", "In the Books", "Missing", ...(mode.button && owner ? ["Add to Books"] : [])]}
          empty="Every order in these dates is in the books."
          minWidth={620}
          rows={rows.map((r) => [
            r.made,
            <Link key="o" className="text-navy underline" href={orderPath(r.orderId)}>{orderNumber(r.orderId)}</Link>,
            r.customer ?? "",
            money(r.paidCents),
            money(r.bookedCents),
            money(r.missingCents),
            ...(mode.button && owner
              ? [r.missingCents > 0 ? (
                  <form key="a" action={A.addMissingOrderAction}>
                    <input type="hidden" name="orderId" value={r.orderId} />
                    <button className="text-sm font-bold text-navy underline">Add {money(r.missingCents)}</button>
                  </form>
                ) : "Check by hand"]
              : []),
          ])}
        />
      </div>
    </Card>
  );
}

/** Website-First p5 (Books plan B4, N5; Dec 3, 2026): the money dashboard (only while Books Options shows it). */
async function MoneyDashboard({ today }: { today: string }) {
  const M = await import("@/lib/money-dashboard");
  if (!(await M.dashboardOn())) return null;
  const d = await M.moneyDashboard(today);
  return (
    <Card title="Money Dashboard" note="Read only. Bookings not cancelled; money held is money received for events after today (the books are not changed).">
      <div data-money-dashboard className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Paid in Full" value={`${d.paidFull} (${money(d.paidFullCents)})`} />
        <Stat label="Partly Paid" value={`${d.partly} (${money(d.partlyCents)} paid)`} />
        <Stat label="Balances Due" value={money(d.dueCents)} />
        <Stat label="Held for Future Events" value={money(d.heldCents)} />
        <Stat label="Refunds Waiting for You" value={`${d.refundsWaiting} (${money(d.refundsWaitingCents)})`} />
        <Stat label="Cash and Checks Not Deposited" value={d.offlineTracking ? `${d.offline} (${money(d.offlineCents)})` : "Tracking is off"} />
        <Stat label="Payouts Not in the Bank" value={`${d.payoutExceptions} (${money(d.payoutExceptionsCents)})`} />
      </div>
    </Card>
  );
}

/** Website-First 7 (Books plan N3, N4; Dec 3, 2026): money exceptions and the daily reconciliation (only while Books Options shows them). */
/** Books Spec P5-22: Books files older than the retention years, for the Owner's review (never deleted here). */
async function RetentionReview({ today }: { today: string }) {
  const RT = await import("@/lib/books-retention");
  const r = await RT.filesPastRetention(today);
  if (!r) return null;
  // Q14 (built, Abraham's choice): the Owner may remove one file at a time after looking at it (Books Options, Off)
  const canRemove = (await RT.removeAfterReviewOn()) && (await (await import("@/lib/auth")).currentStaff())?.role === "owner";
  return (
    <Card title={`Files Older Than ${r.years} Years (${r.rows.length})`} note={`Receipts and certificates saved before ${r.cutoff}. ${canRemove ? "Remove takes one file's content away for good after you type the word remove; its record stays." : "For review only: nothing is deleted here."} Ask the accountant before throwing any away.`}>
      <div data-retention-review>
        <Table head={["File", "Saved", "Size", "Open", ...(canRemove ? ["Remove"] : [])]} empty="None yet." minWidth={480} rows={r.rows.map((f) => [f.name, f.createdAt.toLocaleDateString("en-CA", { timeZone: "America/New_York" }), f.sizeBytes ? `${Math.ceil(f.sizeBytes / 1024)} KB` : "Removed", <a key="o" className="text-navy underline" href={`/admin/bookkeeping/files/${f.id}`} target="_blank">View</a>, ...(canRemove ? [f.stillNeeded ? <span key="rm" className="text-xs text-muted" data-still-needed>Still needed: {f.stillNeeded}</span> : f.sizeBytes ? <form key="rm" action={A.removeOldFileAction} className="flex gap-1"><input type="hidden" name="fileId" value={f.id} /><input name="typed" placeholder="Type remove" aria-label="Type the word remove to remove this file" className="input w-28 py-1 text-xs" /><button className="text-xs font-bold text-[#C83A2F]">Remove</button></form> : "—"] : [])])} />
      </div>
    </Card>
  );
}

/** Books Spec P5-30: the full Books export with a data dictionary (Owner only, with the option on). */
async function DisasterExport() {
  if (!(await (await import("@/lib/books-disaster-export")).disasterExportOn())) return null;
  return (
    <Card title="Full Books Export" note="Every Books table as a CSV file, with a data dictionary and a file list, in one zip, so the books can be rebuilt anywhere. Receipts and certificates are in the Books files backup. Each download is logged.">
      <a className="text-sm font-bold text-navy underline" href="/api/admin/books/disaster-export" data-disaster-export>Download Full Books Export (Zip)</a>
    </Card>
  );
}

/** Books Spec P2-22, P2-45, P2-57 to P2-60: the Books Records register (only with "Books Records" on). */
async function BooksRecords() {
  const renewDays = await (await import("@/lib/books-records")).renewRemindDays(); // Books Options, empty = 30
  const R = await import("@/lib/books-records");
  if (!(await R.recordsOn())) return null;
  const list = await R.listRecords(Object.keys(R.RECORD_KINDS));
  const { currentStaff } = await import("@/lib/auth");
  const owner = (await currentStaff())?.role === "owner";
  const kinds = Object.entries(R.RECORD_KINDS) as [keyof typeof R.RECORD_KINDS, (typeof R.RECORD_KINDS)[keyof typeof R.RECORD_KINDS]][];
  return (
    <Card title={`Books Records (${list.length})`} note="Collection notes, staff reimbursement requests, insurance policies and claims, permits and registrations. Kept for good (closed, never deleted). Nothing here pays, renews or claims anything.">
      <details className="mb-3">
        <summary className="cursor-pointer text-sm font-bold text-navy">Add a Record</summary>
        <form action={A.addRecordAction} className="mt-2 space-y-3" data-record-form>
          <Grid>
            <Field label="Kind"><select aria-label="Kind" name="kind" className="input" required defaultValue="">{[<option key="" value="">Choose</option>, ...kinds.map(([k, v]) => <option key={k} value={k}>{v.label}</option>)]}</select></Field>
            <Field label="Name" hint="For example the customer, the policy or the permit."><input name="title" className="input" required /></Field>
            <Field label="Booking Number" hint="If it belongs to a booking."><input name="orderId" className="input" /></Field>
            <Field label="Amount ($)" hint="Reimbursement, premium or claim amount."><input name="amount" inputMode="decimal" className="input" /></Field>
            <Field label="Starts On"><input type="date" name="startsOn" className="input" /></Field>
            <Field label="Ends On" hint={`Policies and permits: a reminder shows ${renewDays} days before.`}><input type="date" name="endsOn" className="input" /></Field>
            <Field label="Check Back On"><input type="date" name="followUpOn" className="input" /></Field>
            <Field label="File (PDF or Photo)"><FileInput /></Field>
            {Object.entries(R.FIELD_LABEL).map(([k, label]) => (
              <Field key={k} label={label}><input name={`d_${k}`} className="input" /></Field>
            ))}
          </Grid>
          <Save label="Save Record" />
        </form>
      </details>
      <div data-records>
        <Table
          head={["Number", "Kind", "Name", "Details", "Dates", "Amount", "Status", "Decide"]}
          empty="No records yet."
          minWidth={980}
          rows={list.map((r) => [
            r.id,
            R.RECORD_KINDS[r.kind as keyof typeof R.RECORD_KINDS]?.label ?? r.kind,
            <>{r.title}{r.orderId ? <span className="block text-xs text-muted">{orderNumber(r.orderId)}</span> : null}{r.fileId ? <a className="block text-xs text-navy underline" href={`/admin/bookkeeping/files/${r.fileId}`} target="_blank">File</a> : null}</>,
            <span key="d" className="text-xs">{Object.entries(r.details).map(([k, v]) => `${R.FIELD_LABEL[k] ?? "Note"}: ${v}`).join("; ")}</span>,
            <span key="t" className="text-xs">{[r.startsOn && `from ${r.startsOn}`, r.endsOn && `ends ${r.endsOn}`, r.followUpOn && `follow up ${r.followUpOn}`].filter(Boolean).join(", ")}</span>,
            r.amountCents == null ? "" : money(r.amountCents),
            r.status === "requested" ? "Waiting for the Owner" : r.status === "approved" ? "Approved" : r.status === "declined" ? "Declined" : r.status === "closed" ? "Closed" : "Open",
            r.kind === "reimbursement" || r.kind === "damage_deposit" ? (
              r.status === "requested" && owner ? (
                <div key="x" className="flex gap-2">
                  <form action={A.decideRecordAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="approved" /><ConfirmSubmit message={r.kind === "reimbursement" ? `Approve paying back ${money(r.amountCents ?? 0)}? Nothing is paid from here; record the payment in Expenses.` : `Approve keeping ${money(r.amountCents ?? 0)} of the deposit? Nothing is charged or refunded from here.`} className="text-xs font-bold text-navy">Approve</ConfirmSubmit></form>
                  <form action={A.decideRecordAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="declined" /><button className="text-xs font-bold text-muted">Decline</button></form>
                </div>
              ) : ""
            ) : r.status !== "closed" ? (
              <form key="c" action={A.decideRecordAction} className="flex gap-1"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="closed" /><input name="note" placeholder="Note" aria-label="Note" className="input w-24 py-1 text-xs" /><button className="text-xs font-bold text-navy">Close</button></form>
            ) : "",
          ])}
        />
      </div>
    </Card>
  );
}

/** Books Spec P1-16 to P1-19: setup progress and the opening balances form (only with "Books Setup Helper" on). */
async function BooksSetup({ today }: { today: string }) {
  const S = await import("@/lib/books-setup");
  if (!(await S.setupHelperOn())) return null;
  const steps = await S.setupProgress();
  const open = await S.openingEntry();
  const accts = open ? [] : await S.openingAccounts();
  const done = steps.filter((x) => x.done).length;
  return (
    <>
      <Card title={`Books Setup (${done} of ${steps.length} Done)`} note={done === steps.length ? "Setup is complete." : "What is left to set up the books, and where to do it."}>
        <div data-books-setup>
          <Table head={["Step", "Done", "Where"]} empty="" minWidth={480} rows={steps.map((x) => [x.label, x.done ? "Yes" : "Not yet", x.where])} />
        </div>
      </Card>
      <Card title="Opening Balances" note="Enter each balance on the opening day. Assets as they are; liabilities and equity as amounts owed or put in. A minus sign is for the other side (for example an overdrawn bank). The total must balance; it is saved as a draft journal entry and posted in General Ledger.">
        {open ? (
          <p className="text-sm" data-opening-entry>Opening balances are journal entry number {open.id} ({open.status}).</p>
        ) : !accts.length ? (
          <p className="text-sm text-muted">Add bank, card, cash, asset, liability and equity accounts in General Ledger, Chart of Accounts first.</p>
        ) : (
          <form action={G.createOpeningAction} className="space-y-2" data-opening-form>
            <Field label="Opening Day"><input type="date" name="date" defaultValue={today} className="input" required /></Field>
            <Grid>
              {accts.map((a) => (
                <Field key={a.id} label={`${a.code} ${a.name}`} hint={a.type === "asset" ? "Asset" : a.type === "liability" ? "Liability" : "Equity"}>
                  <input name={`bal_${a.id}`} inputMode="decimal" className="input" placeholder="0.00" />
                </Field>
              ))}
            </Grid>
            <Save label="Save Opening Balances" />
          </form>
        )}
      </Card>
    </>
  );
}

/** Books Spec P5-12, P5-27: what looks wrong in the books (only with "Books Check" on); read only. */
/** Books Spec P5-14: the Owner's alerts (only with an Alert Amount set). */
async function BooksAlerts({ today }: { today: string }) {
  if ((await (await import("@/lib/auth")).currentStaff())?.role !== "owner") return null;
  const AL = await import("@/lib/books-alerts");
  const list = await AL.booksAlerts(today);
  if (!list) return null;
  const back = await AL.alertDays(); // Books Options, empty = 7
  return (
    <Card title={`Alerts (${list.length})`} note={`The last ${back} days: large expenses, bills and refunds, refunds that failed, the cash forecast below zero, and vendor details entered again. Shown here only; nothing is sent or changed.`}>
      <div data-books-alerts>
        <Table head={["Date", "What", "Amount", "Open"]} empty="No alerts." minWidth={560} rows={list.map((x, i) => [x.date, x.label, x.cents == null ? "" : money(x.cents), <Link key={i} className="text-navy underline" href={x.href}>Open</Link>])} />
      </div>
    </Card>
  );
}

async function BooksCheck({ today }: { today: string }) {
  const H = await import("@/lib/books-health");
  if (!(await H.healthOn())) return null;
  const list = await H.booksCheck(today);
  return (
    <Card title={`Books Check (${list.length})`} note="Possible duplicates, entries that do not balance, expenses with no category, and unusual refunds and expenses from the last 13 months. Look at each; nothing is changed here.">
      <div data-books-check>
        <Table head={["Date", "What", "Amount", "Open"]} empty="Nothing looks wrong." minWidth={560} rows={list.map((x, i) => [x.date, x.label, x.cents == null ? "" : money(x.cents), <Link key={i} className="text-navy underline" href={x.ref}>Open</Link>])} />
      </div>
    </Card>
  );
}

/** Books Spec P1-11: the Owner's notice of months and statements reopened (only with "Confirm Again Before Reopening" on). */
async function ReopenedNotice() {
  const C = await import("@/lib/books-confirm");
  if (!(await C.confirmAgainOn())) return null;
  const list = await C.reopenedNotice();
  if (!list.length) return null;
  return (
    <Card title={`Reopened and Not Closed Again (${list.length})`} note="Months and statements reopened in the last 60 days. Lock or reconcile each again when the fix is done.">
      <div data-reopened-notice>
        <Table
          head={["What", "Reopened", "Reason"]}
          empty="Nothing reopened."
          minWidth={480}
          rows={list.map((x) => [x.what, x.at.toLocaleDateString("en-US", { timeZone: "America/New_York" }), x.reason])}
        />
      </div>
    </Card>
  );
}

async function MoneyExceptions({ today }: { today: string }) {
  const X = await import("@/lib/money-exceptions");
  if (!(await X.exceptionsOn())) return null;
  const list = await X.moneyExceptions(today);
  const { addDaysISO } = await import("@/lib/jewish-calendar");
  const days = await X.dailyReconciliation(addDaysISO(today, -13), today);
  return (
    <>
      <Card title={`Money Exceptions (${list.length})`} note="Money a person must look at. Read only: nothing here is retried, refunded or charged. Open each one to decide.">
        <PlanDownloads report="money-exceptions" from={today} to={today} />
        <div data-money-exceptions>
          <Table
            head={["Date", "What", "Amount", "Booking", "Open"]}
            empty="Nothing needs a look."
            minWidth={620}
            rows={list.map((x) => [x.date, x.label, x.cents == null ? "" : money(x.cents), x.orderId ? orderNumber(x.orderId) : "", <Link key="o" className="text-navy underline" href={x.href}>Open</Link>])}
          />
        </div>
      </Card>
      <Card title="Daily Reconciliation" note="The last 14 days: payments in the books (less refunds), card payouts expected, and bank deposits uploaded. A payout not found in the bank is listed under Money Exceptions.">
        <PlanDownloads report="daily-reconciliation" from={addDaysISO(today, -13)} to={today} />
        <div data-daily-reconciliation>
          <Table
            head={["Day", "In the Books", "Card Payouts", "Payouts Not Matched", "Bank Deposits", ...(days.some((d) => d.invoicesIssuedCents !== undefined) ? ["Invoices Issued", "Invoice Payments"] : [])]}
            empty="No money in these days."
            minWidth={560}
            rows={days.map((d) => [d.day, money(d.bookedCents), money(d.payoutsCents), d.payoutsUnmatched ? String(d.payoutsUnmatched) : "", money(d.bankDepositsCents), ...(d.invoicesIssuedCents !== undefined ? [money(d.invoicesIssuedCents), money(d.invoicePaymentsCents ?? 0)] : [])])}
          />
        </div>
      </Card>
    </>
  );
}

/** Complete Rental System Appendix A (Books plan, later phase; Dec 3, 2026): more reports, each behind its own switch. */
async function MoreReports({ from, to, today }: { from: string; to: string; today: string }) {
  const R = await import("@/lib/books-more-reports");
  const on = async (k: keyof typeof R.MORE_REPORTS) => R.moreReportOn(k);
  const out = [];
  if (await on("booksRptCustomers")) {
    const rows = await R.customersReport(from, to);
    out.push(
      <Card key="c" title="Customers" note={`Events from ${from} to ${to}. Paid is after refunds; average is the booking total.`}>
        <PlanDownloads report="customers" from={from} to={to} />
        <div data-rpt-customers><Table head={["Customer", "Bookings", "Paid", "Average Order", "Last Event"]} empty="No bookings." minWidth={560} rows={rows.map((r) => [r.customer, String(r.bookings), money(r.paidCents), money(r.averageCents), r.lastEvent])} /></div>
      </Card>,
    );
  }
  if (await on("booksRptTowns")) {
    const rows = await R.townsReport(from, to);
    out.push(
      <Card key="t" title="Top Towns" note={`Events from ${from} to ${to}, by the delivery town.`}>
        <PlanDownloads report="towns" from={from} to={to} />
        <div data-rpt-towns><Table head={["Town", "Bookings", "Paid"]} empty="No bookings." minWidth={360} rows={rows.map((r) => [r.town, String(r.bookings), money(r.paidCents)])} /></div>
      </Card>,
    );
  }
  if (await on("booksRptStaff")) {
    const rows = await R.staffReport(from, to);
    out.push(
      <Card key="s" title="Sales by Staff" note={`Events from ${from} to ${to}, by who placed the booking.`}>
        <PlanDownloads report="staff" from={from} to={to} />
        <div data-rpt-staff><Table head={["Placed By", "Bookings", "Total", "Paid"]} empty="No bookings." minWidth={420} rows={rows.map((r) => [r.placedBy, String(r.bookings), money(r.totalCents), money(r.paidCents)])} /></div>
      </Card>,
    );
  }
  if (await on("booksRptItems")) {
    const rows = await R.itemsRentedReport(from, to);
    out.push(
      <Card key="i" title="Items Rented" note={`Events from ${from} to ${to}, most rented first; items not rented at all are at the end.`}>
        <PlanDownloads report="items-rented" from={from} to={to} />
        <div data-rpt-items><Table head={["Item", "Bookings", "Quantity", "List Price Total"]} empty="No items." minWidth={460} rows={rows.map((r) => [r.name, String(r.bookings), String(r.qty), money(r.listCents)])} /></div>
      </Card>,
    );
  }
  if (await on("booksRptExpected")) {
    const e = await R.moneyExpected(today);
    out.push(
      <Card key="e" title="Money Expected" note="Bookings in the next three months that are not cancelled: balances still due by event day, and each month booked ahead.">
        <PlanDownloads report="expected" from="" to="" />
        <div data-rpt-expected>
          <Table head={["Month", "Bookings", "Booked", "Paid", "Still Due"]} empty="Nothing booked ahead." minWidth={480} rows={e.byMonth.map((m) => [m.month, String(m.bookings), money(m.bookedCents), money(m.paidCents), money(m.dueCents)])} />
          <Table head={["Event Day", "Bookings with a Balance", "Still Due"]} empty="No balances due." minWidth={380} rows={e.byDay.map((d) => [d.day, String(d.bookings), money(d.dueCents)])} />
        </div>
      </Card>,
    );
  }
  if (await on("booksRptOverpaid")) {
    const rows = await R.overpaidReport();
    out.push(
      <Card key="o" title="Overpaid Bookings" note="Money kept (paid less refunds) is more than the total. You decide: refund it (with your approval) or keep it.">
        <PlanDownloads report="overpaid" from="" to="" />
        <div data-rpt-overpaid><Table head={["Booking", "Event Date", "Status", "Total", "Kept", "Over"]} empty="No overpaid bookings." minWidth={520} rows={rows.map((r) => [<Link key="o" className="text-navy underline" href={orderPath(r.orderId)}>{orderNumber(r.orderId)}</Link>, r.eventDate, r.status, money(r.totalCents), money(r.keptCents), money(r.overCents)])} /></div>
      </Card>,
    );
  }
  if (await R.moreReport2On("booksRptOverdue")) {
    const rows = await R.overdueReport(today);
    out.push(
      <Card key="od" title="Overdue Balances" note={`Event day passed and money still due. Total: ${money(rows.reduce((t, r) => t + r.dueCents, 0))}.`}>
        <PlanDownloads report="overdue" from="" to="" />
        <div data-rpt-overdue><Table head={["Booking", "Customer", "Event Date", "Days Since", "Still Due"]} empty="Nothing overdue." minWidth={520} rows={rows.map((r) => [<Link key="o" className="text-navy underline" href={orderPath(r.orderId)}>{orderNumber(r.orderId)}</Link>, r.customer ?? "", r.eventDate, String(r.daysLate), money(r.dueCents)])} /></div>
      </Card>,
    );
  }
  if (await R.moreReport2On("booksRptFeesTips")) {
    const rows = await R.feesTipsReport(from, to);
    out.push(
      <Card key="ft" title="Delivery Fees and Tips" note={`From ${from} to ${to}, by month, less refunds.`}>
        <PlanDownloads report="fees-tips" from={from} to={to} />
        <div data-rpt-fees-tips><Table head={["Month", "Delivery Fees", "Tips"]} empty="None in these dates." minWidth={360} rows={rows.map((r) => [r.month, money(r.deliveryCents), money(r.tipCents)])} /></div>
      </Card>,
    );
  }
  if (await R.moreReport2On("booksRptYearCompare")) {
    const y = await R.yearCompare(Number(to.slice(0, 4)));
    const top = Math.max(1, ...y.rows.flatMap((r) => [r.thisYearCents, r.lastYearCents]));
    const bar = (c: number, cls: string) => <div className={`h-2 rounded ${cls}`} style={{ width: `${Math.max(0, Math.round((c / top) * 100))}%` }} />;
    out.push(
      <Card key="yc" title={`Year Against Year: ${y.year} and ${y.year - 1}`} note={`Income before sales tax, less refunds. ${y.year}: ${money(y.thisYearCents)}; ${y.year - 1}: ${money(y.lastYearCents)}.`}>
        <PlanDownloads report="year-compare" from={`${y.year}-01-01`} to={`${y.year}-12-31`} />
        <div data-rpt-year-compare><Table head={["Month", String(y.year), String(y.year - 1), "Change", "Chart"]} empty="" minWidth={560} rows={y.rows.map((r) => [r.month, money(r.thisYearCents), money(r.lastYearCents), money(r.changeCents), <div key="b" className="w-40 space-y-1">{bar(r.thisYearCents, "bg-navy")}{bar(r.lastYearCents, "bg-gray-300")}</div>])} /></div>
      </Card>,
    );
  }
  if ((await R.payReportOn()) && (await (await import("@/lib/auth")).currentStaff())?.role === "owner") {
    const rows = await R.payReport(from, to); // Y3: Owner only, never pays anyone
    out.push(
      <Card key="pay" title="Pay by Person" note={`From ${from} to ${to}: contractor payments and expenses in a payroll, wage or labor category, by person and month. A report only; it never pays anyone.`}>
        <PlanDownloads report="pay" from={from} to={to} />
        <div data-rpt-pay><Table head={["Month", "Person", "Contractor Payments", "Wages", "Total", "Payments"]} empty="No pay entered in these dates." minWidth={560} rows={rows.map((r) => [r.month, r.person, money(r.contractorCents), money(r.wagesCents), money(r.totalCents), String(r.payments)])} /></div>
      </Card>,
    );
  }
  if (await R.moreReport3On("booksRptKpi")) {
    const rows = await R.kpiByMonth(from, to);
    out.push(
      <Card key="kpi" title="Business KPIs by Month" note={`Events from ${from} to ${to}, not cancelled or expired. A repeat booking is from a customer who booked before.`}>
        <PlanDownloads report="kpi" from={from} to={to} />
        <div data-rpt-kpi><Table head={["Month", "Bookings", "Booked", "Average Order", "New Customers", "Repeat Bookings"]} empty="No bookings." minWidth={560} rows={rows.map((r) => [r.month, String(r.bookings), money(r.bookedCents), money(r.averageCents), String(r.newCustomers), String(r.repeatBookings)])} /></div>
      </Card>,
    );
  }
  if (await R.moreReport3On("booksRptTelecom")) {
    const rows = await R.telecomCosts(from, to);
    const tw = (await R.twilioUsageOn()) ? await R.twilioUsage(from, to) : undefined; // Q11: read only
    out.push(
      <Card key="tel" title="Phone and Text Costs" note="Bills entered as expenses in a category with phone or telecom in its name, by month, with the taxes and fees on them.">
        <PlanDownloads report="telecom" from={from} to={to} />
        <div data-rpt-telecom><Table head={["Month", "Bills", "Cost", "Taxes and Fees"]} empty="No phone or text bills entered in these dates." minWidth={400} rows={rows.map((r) => [r.month, String(r.bills), money(r.costCents), money(r.taxCents)])} /></div>
        {tw !== undefined && (
          <div className="mt-3" data-rpt-telecom-twilio>
            <p className="mb-1 text-sm font-bold">From Twilio&rsquo;s Usage Report</p>
            {tw === null ? <p className="text-sm text-muted">Twilio did not answer, or is not set up. The bills above still count.</p> : <Table head={["Month", "Calls", "Texts", "Phone Numbers", "Total"]} empty="No Twilio usage in these dates." minWidth={480} rows={tw.map((r) => [r.month, money(r.callsCents), money(r.textsCents), money(r.numbersCents), money(r.totalCents)])} />}
          </div>
        )}
      </Card>,
    );
  }
  if (await R.routeCostOn()) {
    const rows = await R.routeCosts(from, to);
    out.push(
      <Card key="rc" title="Delivery Day Costs" note={`From ${from} to ${to}. Fuel and vehicle and labor are the expenses entered on that day; miles are from the mileage log (no rate per mile is used).`}>
        <PlanDownloads report="route-cost" from={from} to={to} />
        <div data-rpt-route-cost><Table head={["Day", "Deliveries", "Pickups", "Miles", "Fuel and Vehicle", "Labor", "Cost per Stop"]} empty="No delivery days." minWidth={620} rows={rows.map((r) => [r.day, String(r.deliveries), String(r.pickups), (r.milesTenths / 10).toFixed(1), money(r.vehicleCents), money(r.laborCents), r.perStopCents == null ? "" : money(r.perStopCents)])} /></div>
      </Card>,
    );
  }
  if (await R.jobCostOn()) {
    const j = await R.jobCostReport(from, to);
    out.push(
      <Card key="jc" title="Profit per Event" note={`Events from ${from} to ${to}. Money in ${money(j.incomeCents)}; costs entered with a booking number ${money(j.costCents)}; left ${money(j.profitCents)}. Enter a cost with its booking number to count it here.`}>
        <PlanDownloads report="job-cost" from={from} to={to} />
        <div data-rpt-job-cost><Table head={["Booking", "Event Date", "Customer", "Money In", "Expenses", "Contractors", "Card Fees", "Left"]} empty="No events." minWidth={720} rows={j.rows.map((r) => [<Link key="o" className="text-navy underline" href={orderPath(r.orderId)}>{orderNumber(r.orderId)}</Link>, r.eventDate, r.customer, money(r.incomeCents), money(r.expenseCents), money(r.contractorCents), money(r.feeCents), money(r.profitCents)])} /></div>
      </Card>,
    );
  }
  return out.length ? <>{out}</> : null;
}

/** Books plan B10 (Website-First p8): Excel and CSV downloads for the plan reports (printing gives a PDF). */
function PlanDownloads({ report, from, to }: { report: string; from: string; to: string }) {
  const q = (f: string) => `/api/admin/books/export?report=${report}${from ? `&from=${from}&to=${to}` : ""}&format=${f}`;
  return (
    <div className="mb-2 flex gap-3 text-sm" data-plan-downloads={report}>
      <a className="font-bold text-navy underline" href={q("xlsx")}>Excel</a>
      <a className="font-bold text-navy underline" href={q("csv")}>CSV</a>
    </div>
  );
}

/** Website-First p8 to p9 (Books plan B9, N14; Dec 3, 2026): repeat customers, quote conversion, item utilization. */
async function BusinessReports({ from, to }: { from: string; to: string }) {
  const R = await import("@/lib/books-business-reports");
  if (!(await R.businessReportsOn())) return null;
  const [rc, qc, util] = await Promise.all([R.repeatCustomers(from, to), R.quoteConversion(from, to), R.itemUtilization(from, to)]);
  return (
    <>
      <Card title="Repeat Customers" note={`Customers with an event from ${from} to ${to}. A repeat customer booked before, or more than once in these dates. Paid is after refunds.`}>
        <PlanDownloads report="repeat-customers" from={from} to={to} />
        <div data-repeat-customers className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Customers" value={String(rc.customers)} />
          <Stat label="Repeat Customers" value={`${rc.repeat} (${rc.ratePct}%)`} />
          <Stat label="Paid by Repeat Customers" value={money(rc.repeatPaidCents)} />
          <Stat label="Paid by New Customers" value={money(rc.newPaidCents)} />
        </div>
      </Card>
      <Card title="Quote Conversion" note={`Bookings made from ${from} to ${to}: booked (confirmed, delivered, picked up or paid) against lost (hold ran out, or cancelled unpaid). Lost ones are never counted as sales.`}>
        <PlanDownloads report="quote-conversion" from={from} to={to} />
        <div data-quote-conversion className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Bookings Made" value={String(qc.bookingsMade)} />
          <Stat label="Booked" value={`${qc.booked} (${qc.bookedPct}%)`} note={money(qc.bookedValueCents)} />
          <Stat label="Lost" value={String(qc.lost)} note={qc.stillOpen ? `${qc.stillOpen} still open` : undefined} />
          <Stat label="Books Quotes Turned Into Invoices" value={`${qc.quotesTurned} of ${qc.quotes} (${qc.quotesPct}%)`} />
        </div>
      </Card>
      <Card title="Item Utilization" note={`Unit-days rented from ${from} to ${to} against the unit-days each item could have been rented (its units, or its quantity, times the days). Cancelled and expired bookings are left out.`}>
        <PlanDownloads report="utilization" from={from} to={to} />
        <div data-item-utilization>
          <Table
            head={["Item", "Units", "Rented Unit-Days", "Possible Unit-Days", "Used"]}
            empty="No items."
            minWidth={520}
            rows={util.map((r) => [r.name, String(r.units), String(r.rentedUnitDays), String(r.possibleUnitDays), `${r.pct}%`])}
          />
        </div>
      </Card>
    </>
  );
}

/** Website-First p8 (Books plan B8, N13; Dec 3, 2026): equipment value and repairs (only while Books Options shows it). */
async function UnitValues() {
  const U = await import("@/lib/books-unit-values");
  if (!(await U.unitValuesOn())) return null;
  const v = await U.unitValues();
  const c = (x: number | null) => (x == null ? "Not entered" : money(x));
  return (
    <Card title="Equipment Value and Repairs" note={`Cost ${money(v.costCents)}; replacement value ${money(v.replacementCents)}${v.missingValues ? `; ${v.missingValues} unit${v.missingValues === 1 ? "" : "s"} with no replacement value yet (enter it in Equipment Units)` : ""}. Never shown on the website.`}>
      <PlanDownloads report="unit-values" from="" to="" />
      <div data-unit-values>
        <Table
          head={["Item", "Unit", "Bought", "Cost", "Replacement Value", "Condition", "Repairs"]}
          empty="No equipment units yet."
          minWidth={720}
          rows={v.rows.map((r) => [r.item, r.code, r.purchaseDate ?? "", c(r.costCents), c(r.replacementCents), r.condition, r.repairs.length ? r.repairs.map((x) => `${x.day} ${x.status}${x.reason ? `: ${x.reason}` : ""}`).join("; ") : "None"])}
        />
      </div>
      {/* Q10 (built, Abraham's choice): a list of values, for whom Books Options allows */}
      {(await U.unitValuesWho()) && (
        <form action={A.saveUnitValuesAction} className="mt-3 space-y-2" data-unit-values-form>
          <label className="block text-sm font-bold" htmlFor="unit-values">Enter Values (One Unit a Line)</label>
          <textarea id="unit-values" name="values" rows={4} className="input w-full" placeholder={"BH-01: 2500.00, 1800.00\nBH-02: 2500.00"} />
          <p className="text-sm text-muted">Unit code, then the replacement value, then the cost if you have it. Every line is checked before anything is saved.</p>
          <Save />
        </form>
      )}
    </Card>
  );
}

/** Q18 (built, Abraham's choice): money in and out by location (only when the Owner lists locations). */
async function ByLocation({ from, to }: { from: string; to: string }) {
  const L = await import("@/lib/books-locations");
  const rows = await L.byLocation(from, to);
  if (!rows) return null;
  return (
    <Card title="By Location" note={`From ${from} to ${to}. Money in (before sales tax, less refunds) and money out by the location chosen on each entry; entries with no location show as Not Chosen. Combined is the total.`}>
      <div data-by-location>
        <Table head={["Location", "Money In", "Money Out", "Net"]} empty="" minWidth={420} rows={rows.map((r) => [r.location, money(r.inCents), money(r.outCents), <b key="n">{money(r.inCents - r.outCents)}</b>])} />
      </div>
    </Card>
  );
}

/** D1 (built as far as it is free): what an accounting sync would send; nothing is connected or sent. */
async function AccountingSyncPreview({ from, to }: { from: string; to: string }) {
  const p = await (await import("@/lib/books-accounting-sync")).syncPreview(from, to);
  if (!p) return null;
  const label = p.target === "qbo" ? "QuickBooks Online" : "Xero";
  return (
    <Card title={`${label} Sync Preview`} note={`What would be sent for ${from} to ${to}: ${p.count} ${p.count === 1 ? "entry" : "entries"} (the first ${Math.min(p.count, p.items.length)} shown). Nothing is connected or sent. Connecting needs a paid subscription and Abraham's yes. ${p.cost}`}>
      <pre className="max-h-96 overflow-auto rounded bg-gray-50 p-3 text-xs" data-sync-preview>{JSON.stringify(p.items, null, 2)}</pre>
      <SyncSafeguards from={from} to={to} />
    </Card>
  );
}

/** CR-B122: the sync log and the exception list (new, unchanged and changed entries; reconciled ones never overwritten). */
async function SyncSafeguards({ from, to }: { from: string; to: string }) {
  const plan = (await (await import("@/lib/books-accounting-sync")).syncPlan(from, to)) ?? [];
  const n = (a: string) => plan.filter((r) => r.action === a).length;
  const exceptions = plan.filter((r) => r.action === "exception");
  return (
    <div className="mt-3 space-y-2" data-sync-safeguards>
      <p className="text-sm">New: {n("new")}. Changed: {n("update")}. Sent already (skipped): {n("unchanged")}. Exception List: {exceptions.length}.</p>
      {exceptions.length > 0 && <Table head={["Entry", "Why"]} empty="" minWidth={420} rows={exceptions.map((r) => [`B${r.id}`, r.why])} />}
      <form action={A.recordSyncSentAction} className="flex items-center gap-2">
        <input type="hidden" name="from" value={from} />
        <input type="hidden" name="to" value={to} />
        <button className="rounded border px-3 py-1 text-sm">Record as Sent</button>
      </form>
    </div>
  );
}

/** Books Spec P1-33, P1-34 (Dec 3, 2026): deposits held for future events (only with the accountant's OK in Books Options). */
async function DepositsHeld({ from, to }: { from: string; to: string }) {
  const D = await import("@/lib/books-deposits-held");
  const view = await D.earnedView(from, to);
  if (!view) return null;
  const held = (await D.heldDeposits(to))!;
  return (
    <Card title="Deposits Held for Future Events" note={`Money in the books (before sales tax) for events after ${to}${view.rule === "eventDone" ? " or not yet marked Delivered or Picked Up" : ""}. A view for the accountant; nothing in the books is changed.`}>
      <div data-deposits-held>
        <Grid>
          <Stat label="Income Received" value={money(view.receivedCents)} />
          <Stat label="Held at the Start" value={money(view.heldAtStartCents)} />
          <Stat label="Held at the End" value={money(view.heldAtEndCents)} />
          <Stat label="Income Earned" value={money(view.earnedCents)} />
        </Grid>
        <Table
          head={["Event Date", "Booking", "Customer", "Status", "Held", "Check"]}
          empty="No deposits held."
          minWidth={620}
          rows={held.rows.map((r) => [r.eventDate, <Link key="o" className="text-navy underline" href={orderPath(r.orderId)}>{orderNumber(r.orderId)}</Link>, r.customer ?? "", r.status, money(r.heldCents), r.flag ?? ""])}
        />
      </div>
    </Card>
  );
}

/** Books Spec 4.3 (Dec 3, 2026): reconcile the bank or card account to a statement (only while Books Options has it on). */
async function Reconcile({ sp }: { sp: Record<string, string | undefined> }) {
  const R = await import("@/lib/books-reconcile");
  if (!(await R.reconcileOn())) return null;
  const { parseMoney } = await import("@/lib/books");
  const { currentStaff } = await import("@/lib/auth");
  const owner = (await currentStaff())?.role === "owner";
  const confirmTyped = owner && (await (await import("@/lib/books-confirm")).confirmAgainOn());
  const account = sp.racct === "card" ? "card" : "bank";
  const begin = parseMoney(sp.rbegin ?? "");
  const end = parseMoney(sp.rend ?? "");
  const ready = sp.rfrom && sp.rto && begin !== null && end !== null && isValidISO(sp.rfrom) && isValidISO(sp.rto) && sp.rfrom <= sp.rto;
  const v = ready ? await R.reconcileView(account, sp.rfrom!, sp.rto!, begin!, end!) : null;
  const past = await R.listReconciliations();
  const shown = sp.rec && isDbId(Number(sp.rec)) ? await R.reconciliationById(Number(sp.rec)) : null;
  const acct = (a: string) => (a === "card" ? "Credit Card" : "Bank Account");
  return (
    <>
      <Card title="Reconcile to a Statement" note="Enter the statement's dates and balances. The statement lines uploaded for those dates must add up from the beginning balance to the ending balance, and each must be matched or ignored. Reconciled only at a zero difference, or with an adjustment the Owner approves with a note.">
        <form className="flex flex-wrap items-end gap-3" data-reconcile-form>
          <input type="hidden" name="tab" value="bank" />
          <Field label="Account"><select aria-label="Account" name="racct" defaultValue={account} className="input"><option value="bank">Bank Account</option><option value="card">Credit Card</option></select></Field>
          <Field label="First Date"><input type="date" name="rfrom" defaultValue={sp.rfrom ?? ""} className="input" required /></Field>
          <Field label="Statement Date"><input type="date" name="rto" defaultValue={sp.rto ?? ""} className="input" required /></Field>
          <Field label="Beginning Balance ($)"><input name="rbegin" inputMode="decimal" defaultValue={sp.rbegin ?? ""} className="input" required /></Field>
          <Field label="Ending Balance ($)"><input name="rend" inputMode="decimal" defaultValue={sp.rend ?? ""} className="input" required /></Field>
          <button className="btn-dark">Check</button>
        </form>
        {v && (
          <div className="mt-4 space-y-3" data-reconcile-view>
            <Grid>
              <Stat label="Beginning Balance" value={money(v.beginningCents)} />
              <Stat label="Statement Lines" value={money(v.linesCents)} />
              <Stat label="Ending Balance" value={money(v.endingCents)} />
              <Stat label="Difference" value={money(v.differenceCents)} />
            </Grid>
            <Table head={["Date", "Statement Line", "Amount", "Status"]} empty="No statement lines uploaded for these dates." minWidth={520} rows={v.waiting.map((l) => [l.lineDate, maskAccountNumbers(l.description), money(l.amountCents), "Waiting: match or ignore it"])} />
            {v.uncleared.length > 0 && (
              <>
                <p className="text-sm font-bold">In the Books, Not on Any Statement Yet</p>
                <p className="text-xs text-black/60">Deposits in transit, checks not cleared yet, or entries to check. Cash is left out.</p>
                <Table head={["Date", "Entry", "Type", "Way", "Amount"]} empty="" minWidth={480} rows={v.uncleared.map((e) => [e.date, `Number ${e.id}`, e.kind, e.method ?? "", money(e.cents)])} />
              </>
            )}
            <form action={A.completeReconciliationAction} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="account" value={account} />
              <input type="hidden" name="from" value={v.from} />
              <input type="hidden" name="to" value={v.to} />
              <input type="hidden" name="begin" value={(v.beginningCents / 100).toFixed(2)} />
              <input type="hidden" name="end" value={(v.endingCents / 100).toFixed(2)} />
              <Field label="Statement File (Optional)"><FileInput /></Field>
              {(v.differenceCents !== 0 || v.waiting.length > 0) && owner && <Field label="Why the Owner Approves the Adjustment"><input name="note" className="input" /></Field>}
              <ConfirmSubmit message={v.differenceCents === 0 && v.waiting.length === 0 ? "Mark these dates as reconciled? A record is kept for good." : `Reconcile with an adjustment of ${money(v.differenceCents)}? Only the Owner can approve this.`} className="btn-dark">Mark as Reconciled</ConfirmSubmit>
            </form>
          </div>
        )}
      </Card>
      <Card title="Reconciliations Done" note="Each record is kept for good. Reopening is Owner only, with a reason; the record stays.">
        <PlanDownloads report="reconciliations" from="2000-01-01" to={todayISO()} />
        <div data-reconciliations>
          <Table
            head={["Account", "Dates", "Ending Balance", "Adjustment", "Status", "View", ...(owner ? ["Reopen"] : [])]}
            empty="No reconciliations yet."
            minWidth={620}
            rows={past.map((r) => [
              acct(r.account),
              `${r.periodFrom} to ${r.statementDate}`,
              money(r.endingCents),
              r.adjustmentCents ? `${money(r.adjustmentCents)}: ${r.adjustmentNote ?? ""}` : "None",
              r.status === "completed" ? "Reconciled" : `Reopened: ${r.reopenReason ?? ""}`,
              <Link key="v" className="text-navy underline" href={`/admin/bookkeeping?tab=bank&rec=${r.id}`}>View</Link>,
              ...(owner
                ? [r.status === "completed" ? (
                    <form key="r" action={A.reopenReconciliationAction} className="flex gap-1">
                      <input type="hidden" name="id" value={r.id} />
                      <input name="reason" placeholder="Reason" aria-label="Reason to reopen" className="input w-28 py-1 text-xs" required />
                      {confirmTyped && <input name="typed" placeholder={r.statementDate} aria-label={`Type ${r.statementDate} to confirm`} className="input w-28 py-1 text-xs" required data-typed-confirm />}
                      <ConfirmSubmit message="Reopen this reconciliation? Its record stays." className="text-xs font-bold text-[#C83A2F]">Reopen</ConfirmSubmit>
                    </form>
                  ) : ""]
                : []),
            ])}
          />
        </div>
      </Card>
      {shown && (
        <Card title={`Reconciliation of ${shown.periodFrom} to ${shown.statementDate}`} note={`${acct(shown.account)}. Beginning ${money(shown.beginningCents)}, statement lines ${money(shown.linesCents)}, ending ${money(shown.endingCents)}, difference ${money(shown.differenceCents)}. Done ${shown.completedAt.toLocaleDateString("en-US", { timeZone: "America/New_York" })}. Print with the browser's Print.`}>
          <div data-reconciliation-record>
            <Table head={["Date", "Statement Line", "Amount", "Status"]} empty="No lines." minWidth={520} rows={shown.snapshot.lines.map((l) => [l.date, maskAccountNumbers(l.description), money(l.cents), l.status])} />
            {shown.statementFileId && <p className="mt-2 text-sm"><Link className="text-navy underline" href={`/admin/bookkeeping/files/${shown.statementFileId}`}>Statement File</Link></p>}
          </div>
        </Card>
      )}
    </>
  );
}

/** Books Spec Phase 0 (Dec 3, 2026): the paid services register (only while Books Options shows it). */
/** Books Spec P1-13 (Dec 3, 2026): the month close checklist (while Books Options shows it); last month to start. */
async function CloseChecklist({ month }: { month?: string } = {}) {
  const C = await import("@/lib/books-close-checklist");
  const mode = await C.closeChecklistMode();
  if (!mode) return null;
  const t = todayISO();
  const last = new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
  const m = month && /^\d{4}-\d{2}$/.test(month) ? month : last;
  const items = await C.closeChecklist(m);
  const open = items.filter((i) => i.open).length;
  return (
    <Card title={`Month Close Checklist: ${m}`} note={open ? `${open} item${open === 1 ? "" : "s"} open.${mode === "block" ? " The month can be locked when nothing is open." : ""}` : "Nothing open. The month is ready to lock."}>
      <form method="get" className="mb-3 flex flex-wrap items-end gap-3">
        <input type="hidden" name="tab" value="settings" />
        <Field label="Month"><input type="month" name="closeMonth" defaultValue={m} className="input" /></Field>
        <button className="btn-ghost text-sm">Check</button>
      </form>
      <div data-close-checklist>
        <Table head={["Item", "How Many", "Amount", "Status"]} empty="" minWidth={520} rows={items.map((i) => [i.note ? `${i.label} (${i.note})` : i.label, String(i.count), i.cents == null ? "" : money(i.cents), i.open ? "Open" : "Done"])} />
      </div>
    </Card>
  );
}

/** Website-First p9 (Books plan B6, N8; Dec 3, 2026): the ready-made Bookkeeper role (Owner, while Books Options offers it). */
async function BookkeeperRole() {
  const R = await import("@/lib/books-roles");
  if (!(await R.bookkeeperRoleOffered())) return null;
  const { currentStaff } = await import("@/lib/auth");
  if ((await currentStaff())?.role !== "owner") return null;
  return (
    <Card title="Bookkeeper Role" note="Adds a role named Bookkeeper to Staff > Roles, once: Books, adding and correcting entries, and downloads. No charging cards, refunds, prices, orders, customers, staff, settings or phone screens. Change its ticks in Staff > Roles.">
      <form action={A.addBookkeeperRoleAction} data-bookkeeper-role-add>
        <button className="btn-ghost text-sm">Add the Bookkeeper Role</button>
      </form>
    </Card>
  );
}

async function PaidServices() {
  const P = await import("@/lib/paid-services");
  if (!(await P.paidServicesShown())) return null;
  const list = await P.listPaidServices();
  const { currentStaff } = await import("@/lib/auth");
  const owner = (await currentStaff())?.role === "owner";
  const cost = (c: number | null) => (c == null ? "" : money(c));
  const fields = (v?: (typeof list)[number]) => (
    <Grid>
      <Field label="Service"><input name="name" defaultValue={v?.name ?? ""} className="input" required /></Field>
      <Field label="What For"><input name="purpose" defaultValue={v?.purpose ?? ""} className="input" /></Field>
      <Field label="Plan"><input name="plan" defaultValue={v?.plan ?? ""} className="input" /></Field>
      <Field label="Connected Accounts"><input name="accounts" defaultValue={v?.accounts ?? ""} className="input" /></Field>
      <Field label="Billing"><input name="billing" defaultValue={v?.billing ?? ""} className="input" /></Field>
      <Field label="Price"><input name="price" defaultValue={v?.price ?? ""} className="input" /></Field>
      <Field label="About per Month ($)"><input name="monthly" inputMode="decimal" defaultValue={v?.monthlyCents != null ? (v.monthlyCents / 100).toFixed(2) : ""} className="input" /></Field>
      <Field label="About per Year ($)"><input name="annual" inputMode="decimal" defaultValue={v?.annualCents != null ? (v.annualCents / 100).toFixed(2) : ""} className="input" /></Field>
      <Field label="Overage or Usage Fees"><input name="overage" defaultValue={v?.overage ?? ""} className="input" /></Field>
      <Field label="Free Trial Ends"><input type="date" name="trialEnds" defaultValue={v?.trialEnds ?? ""} className="input" /></Field>
      <Field label="Renews On"><input type="date" name="renewsOn" defaultValue={v?.renewsOn ?? ""} className="input" /></Field>
      <Field label="Renewal Terms"><input name="renewal" defaultValue={v?.renewal ?? ""} className="input" /></Field>
      <Field label="How to Cancel"><input name="cancellation" defaultValue={v?.cancellation ?? ""} className="input" /></Field>
      <Field label="Usage"><input name="usage" defaultValue={v?.usage ?? ""} className="input" /></Field>
    </Grid>
  );
  return (
    <Card title="Paid Services" note="Owner only. Every paid or possibly paid service, with its price and terms. Approve only records your yes with the price you saw; nothing here signs up, buys, renews or turns a service on. A changed price needs your yes again.">
      <div data-paid-services>
        <Table
          head={["Service", "What For", "Price", "Per Month", "Per Year", "Trial Ends", "Renews", "Status", ...(owner ? ["Decide"] : [])]}
          empty="No services listed."
          minWidth={760}
          rows={list.map((v) => [
            v.name,
            v.purpose,
            v.price,
            cost(v.monthlyCents),
            cost(v.annualCents),
            v.trialEnds ?? "",
            v.renewsOn ?? "",
            P.SERVICE_STATUS[v.status as keyof typeof P.SERVICE_STATUS] ?? v.status,
            ...(owner
              ? [
                  <form key="d" action={A.decidePaidServiceAction} className="flex gap-1">
                    <input type="hidden" name="id" value={v.id} />
                    <select name="status" defaultValue={v.status} aria-label={`Decision for ${v.name}`} className="input py-1 text-xs">
                      {Object.entries(P.SERVICE_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                    <ConfirmSubmit message={`Record this decision for ${v.name}? Price: ${v.price || "not entered"}. Nothing is signed up for or turned on.`} className="text-xs font-bold text-navy underline">Save</ConfirmSubmit>
                  </form>,
                ]
              : []),
          ])}
        />
      </div>
      {owner && (
        <>
          {list.map((v) => (
            <details key={v.id} className="mt-2">
              <summary className="cursor-pointer text-sm font-bold text-navy">Change {v.name}</summary>
              <form action={A.savePaidServiceAction} className="mt-2 space-y-3">
                <input type="hidden" name="id" value={v.id} />
                {fields(v)}
                <Save />
              </form>
            </details>
          ))}
          <form action={A.addCurrentVendorsAction} className="mt-3" data-paid-vendors-add>
            <button className="btn-ghost text-sm">Add the Vendor Accounts in Use Today</button>
            <span className="ml-2 text-xs text-muted">Vercel, Neon, Twilio, Resend, Sola, Cloudflare, Google Maps, the domain, and Xero and TaxCloud as choices not made. Each is added once, with no price.</span>
          </form>
          <details className="mt-3">
            <summary className="cursor-pointer text-sm font-bold text-navy">Add a Service</summary>
            <form action={A.savePaidServiceAction} className="mt-2 space-y-3" data-paid-service-add>
              {fields()}
              <Save />
            </form>
          </details>
        </>
      )}
    </Card>
  );
}

/** Books Spec rule 4 (Dec 3, 2026): refunds prepared by staff, waiting for the Owner's approval of each exact refund. */
async function RefundRequests() {
  const RR = await import("@/lib/refund-requests");
  const list = await RR.pendingRefundRequests();
  if (!list.length) return null;
  const { currentStaff } = await import("@/lib/auth");
  const owner = (await currentStaff())?.role === "owner";
  const fmt = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <Card title="Refund Requests" note="Prepared by staff. Nothing is refunded until the Owner approves that exact refund. Each request is used once; a failed refund is never tried again by itself.">
      <div className="space-y-3" data-refund-requests>
        {list.map((r) => (
          <div key={r.id} className="rounded-lg border border-black/10 p-3 text-sm" data-refund-request={r.id}>
            <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
              <div><dt className="inline font-bold">Customer: </dt><dd className="inline">{r.customer ?? "Not on file"}</dd></div>
              <div><dt className="inline font-bold">Original Payment: </dt><dd className="inline">{r.payment}</dd></div>
              <div><dt className="inline font-bold">Amount Paid: </dt><dd className="inline">{money(r.paidCents)}</dd></div>
              <div><dt className="inline font-bold">Earlier Refunds: </dt><dd className="inline">{r.earlierRefunds.length ? `${money(r.earlierRefundsCents)} (${r.earlierRefunds.length})` : "None"}</dd></div>
              <div><dt className="inline font-bold">Proposed Refund: </dt><dd className="inline font-bold">{money(r.proposedCents)}</dd></div>
              <div><dt className="inline font-bold">Reason: </dt><dd className="inline">{r.reason}</dd></div>
              <div><dt className="inline font-bold">Booking: </dt><dd className="inline"><Link className="text-navy underline" href={orderPath(r.orderId)}>{r.orderNo}</Link>{r.invoice ? `, invoice ${r.invoice}` : ""}</dd></div>
              <div><dt className="inline font-bold">Sent To: </dt><dd className="inline">{r.destination}</dd></div>
            </dl>
            <p className="mt-1 text-xs text-black/60">Asked by {r.requestedBy ?? "staff"}, {fmt(r.requestedAt)}. {r.status === "failed" ? `Not refunded: ${r.error ?? ""}` : r.status === "approving" ? "Being refunded now." : "Waiting for the Owner."}</p>
            {owner && r.status !== "approving" && (
              <div className="mt-2 flex flex-wrap gap-3">
                {r.status === "pending" && (
                  <form action={A.approveRefundRequestAction}>
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="cents" value={r.proposedCents} />
                    <ConfirmSubmit message={`Approve and refund ${money(r.proposedCents)} on booking ${r.orderNo}? ${r.destination}.`} className="btn-dark">Approve This Refund</ConfirmSubmit>
                  </form>
                )}
                <form action={A.declineRefundRequestAction} className="flex gap-1">
                  <input type="hidden" name="id" value={r.id} />
                  <input name="note" placeholder="Note" aria-label="Note for declining" className="input w-36 py-1 text-xs" />
                  <ConfirmSubmit message="Decline this request? Nothing is refunded." className="text-sm font-bold text-[#C83A2F]">Decline</ConfirmSubmit>
                </form>
              </div>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}

/** B-20: Overview, the balances due this week (only while A Deposit Confirms the Order is on). */
async function BalancesDueThisWeek() {
  const b = await (await import("@/lib/books-reports")).balancesDueThisWeek();
  if (!b) return null;
  return (
    <Card title="Balances Due This Week" note={`The rest of each deposit booking due in the next 7 days (or past its day), by the day it is due. Total: ${money(b.totalCents)}.`}>
      <div data-balances-due-week>
        <Table
          head={["Due By", "Event Date", "Booking", "Customer", "Balance Due"]}
          empty="No balances due this week."
          minWidth={520}
          rows={b.rows.map((r) => [r.dueDate, r.eventDate ?? "", <Link key="o" className="text-navy underline" href={orderPath(r.orderId)}>{orderNumber(r.orderId)}</Link>, r.customer ?? "", money(r.dueCents)])}
        />
      </div>
    </Card>
  );
}

async function ToCollect() {
  const { moneyToCollect } = await import("@/lib/books-reports");
  const { STATUS_LABEL } = await import("@/lib/status-history");
  const c = await moneyToCollect();
  return (
    <Card title="Money Still to Collect" note={`Booked: ${money(c.bookedCents)}. On hold (not booked yet): ${money(c.onHoldCents)}. Every booking not cancelled with a balance due, by event date.`}>
      <div data-to-collect>
        <Table
          head={["Event Date", "Booking", "Customer", "Status", "Balance Due"]}
          empty="Nothing to collect."
          minWidth={560}
          rows={c.rows.slice(0, 50).map((r) => [r.eventDate ?? "", <Link key="o" className="text-navy underline" href={orderPath(r.orderId)}>{orderNumber(r.orderId)}</Link>, r.customer ?? "", `${STATUS_LABEL[r.status] ?? r.status}${r.onHold ? " (not booked yet)" : ""}`, money(r.dueCents)])}
        />
      </div>
      {c.rows.length > 50 && <p className="mt-2 text-sm text-muted">Showing the first 50 of {c.rows.length}. The download under Reports has them all.</p>}
    </Card>
  );
}

/** B-33: Overview, the cash and checks not deposited yet (only when tracked). */
async function NotDeposited() {
  const D = await import("@/lib/books-deposits");
  const from = await D.trackDepositsFrom();
  if (!from) return null;
  const open = await D.undeposited(from);
  return (
    <Card title="Cash and Checks Not Deposited Yet" note="Record each bank deposit under Money In, Payments.">
      <p className="text-lg font-bold" data-not-deposited>
        {money(open.reduce((t, e) => t + e.amountCents, 0))} ({open.length} item{open.length === 1 ? "" : "s"}) <Link className="ml-2 text-sm text-navy underline" href="/admin/bookkeeping?tab=payments">Make a Bank Deposit</Link>
      </p>
    </Card>
  );
}

/** Books Spec P4-16 to P4-18: supplies stock, apart from rental equipment (only with the option on). */
async function Supplies() {
  const S = await import("@/lib/books-supplies");
  if (!(await S.suppliesOn())) return null;
  const list = await S.supplyStock();
  const kindLabel: Record<string, string> = { received: "Received", used: "Used", damaged: "Damaged", reserved: "Reserved for a Booking", released: "Released From a Booking", counted: "Counted (Set on Hand)" };
  return (
    <Card title={`Supplies (${list.length})`} note="Consumable supplies, kept apart from rental equipment. Every change is kept. Stock goes below zero only with the Owner's override and a reason. Nothing is ordered by itself.">
      <form action={A.addSupplyAction} className="mb-3 flex flex-wrap items-end gap-3" data-supply-form>
        <Field label="Supply"><input name="name" className="input" required /></Field>
        <Field label="Unit"><input name="unit" className="input w-24" placeholder="each" /></Field>
        <Field label="Reorder At"><input name="reorderAt" inputMode="numeric" className="input w-24" placeholder="0" /></Field>
        <Save label="Add Supply" />
      </form>
      <div data-supplies>
        <Table
          head={["Supply", "On Hand", "Reserved", "Available", "Damaged", "Reorder At", "Record a Change"]}
          empty="No supplies yet."
          minWidth={900}
          rows={list.map((x) => [
            <>{x.name}{x.low ? <span className="ml-2 rounded bg-[#C83A2F] px-1 text-xs font-bold text-white">Low</span> : null}</>,
            `${x.onHand} ${x.unit}`,
            x.reserved,
            <b key="a" className={x.available < 0 ? "text-[#C83A2F]" : ""}>{x.available}</b>,
            x.damaged,
            x.reorderAt || "None",
            <form key="m" action={A.moveSupplyAction} className="flex flex-wrap gap-1">
              <input type="hidden" name="id" value={x.id} />
              <select name="kind" className="input w-40 py-1 text-xs" aria-label="What happened" defaultValue="received">{S.MOVE_KINDS.map((k) => <option key={k} value={k}>{kindLabel[k]}</option>)}</select>
              <input name="qty" inputMode="numeric" placeholder="Qty" aria-label="Quantity" className="input w-16 py-1 text-xs" />
              <input name="reason" placeholder="Reason" aria-label="Reason" className="input w-28 py-1 text-xs" />
              <input name="orderId" placeholder="Booking" aria-label="Booking number" className="input w-20 py-1 text-xs" />
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="override" /> Owner Override</label>
              <button className="text-xs font-bold text-navy">Save</button>
            </form>,
          ])}
        />
      </div>
    </Card>
  );
}

/** Books Spec P4-15: end-of-day cash count, over or short, with a supervisor's review (only with the option on). */
async function CashCount() {
  const C = await import("@/lib/books-cash-count");
  if (!(await C.cashCountOn())) return null;
  const list = await C.recentCashCounts();
  const today = todayISO();
  const exp = await C.expectedCash(today);
  return (
    <Card title="End-of-Day Cash Count" note={`Count the cash and enter it. The books expect ${money(exp.cents)} today (${exp.basis.toLowerCase()}). A supervisor reviews each count; nothing in the books is changed.`}>
      <form action={A.cashCountAction} className="mb-3 flex flex-wrap items-end gap-3" data-cash-count-form>
        <Field label="Day"><input type="date" name="day" defaultValue={today} className="input" required /></Field>
        <Field label="Cash Counted ($)"><input name="counted" inputMode="decimal" className="input w-32" required /></Field>
        <Field label="Note"><input name="note" className="input w-48" /></Field>
        <Save label="Save Count" />
      </form>
      <div data-cash-counts>
        <Table
          head={["Day", "Counted", "Expected", "Over or Short", "Review"]}
          empty="No counts yet."
          minWidth={640}
          rows={list.map((r) => {
            const diff = Number(r.details.differenceCents);
            return [
              r.startsOn ?? "",
              money(r.amountCents ?? 0),
              money(Number(r.details.expectedCents)),
              <b key="d" className={diff ? "text-[#C83A2F]" : ""}>{diff > 0 ? `Over ${money(diff)}` : diff < 0 ? `Short ${money(-diff)}` : "Even"}</b>,
              r.status === "open" ? (
                <form key="r" action={A.reviewCashCountAction} className="flex gap-1"><input type="hidden" name="id" value={r.id} /><input name="note" placeholder="What was found" aria-label="Review note" className="input w-36 py-1 text-xs" /><button className="text-xs font-bold text-navy">Reviewed</button></form>
              ) : (
                <span key="r" className="text-xs">Reviewed{r.details.review ? `: ${r.details.review}` : ""}</span>
              ),
            ];
          })}
        />
      </div>
    </Card>
  );
}

/** Books #10 (Dec 4, 2026), Books Options "Cash by Staff", off to start: the cash each staff member took in (read only). */
async function CashByStaff() {
  const X = await import("@/lib/books-dec4");
  const mode = await X.cashByStaffMode();
  if (!mode) return null;
  const today = todayISO();
  const c = await X.cashByStaff(today, mode);
  return (
    <Card title="Cash by Staff" note={`${c.basis} (${today}), by the person who entered each payment. Read only: nothing in the books is changed.`}>
      <div data-cash-by-staff>
        <Table head={["Person", "Payments", "Cash"]} empty="No cash yet." minWidth={360} rows={[...c.rows.map((r) => [r.person, String(r.payments), money(r.cents)]), ...(c.rows.length ? [[<b key="t">Total</b>, "", <b key="c">{money(c.totalCents)}</b>]] : [])]} />
      </div>
    </Card>
  );
}

/** Books deep check B-33 (Dec 3, 2026): cash and checks not deposited yet, and Make a Bank Deposit (only when tracked). */
async function BankDeposits() {
  const D = await import("@/lib/books-deposits");
  const from = await D.trackDepositsFrom();
  if (!from) return null;
  const open = await D.undeposited(from);
  const { methodLabel } = await import("@/lib/books-reports");
  const recent = (await D.depositsWithEntries()).slice(0, 10);
  return (
    <>
      <Card title="Make a Bank Deposit" note={`Cash and checks received since ${from} that are not deposited yet. Tick the ones that went in one deposit and enter its date; the bank matcher then matches the deposit's total.`}>
        <form action={A.makeDepositAction} data-bank-deposit>
          <Table
            head={["", "Date", "Method", "Check Number", "From", "Amount"]}
            empty="Nothing waiting: every cash and check payment is deposited."
            minWidth={520}
            rows={open.map((e) => [<input key="c" type="checkbox" name="entryId" value={e.id} aria-label={`Deposit entry ${e.id}`} />, e.entryDate, methodLabel(e), e.checkNo ?? "", e.party ?? (e.orderId ? `Booking Number ${orderNumber(e.orderId)}` : ""), money(e.amountCents)])}
          />
          {open.length > 0 && (
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <Field label="Deposit Date"><input type="date" name="depositDate" defaultValue={todayISO()} className="input" required /></Field>
              <Field label="Notes"><input name="notes" className="input w-48" /></Field>
              <button className="btn-dark">Record the Deposit</button>
            </div>
          )}
        </form>
      </Card>
      {recent.length > 0 && (
        <Card title="Recent Deposits">
          <Table head={["Deposit Date", "Items", "Total"]} empty="" minWidth={360} rows={recent.map((d) => [d.depositDate, d.entryIds.length, money(d.totalCents)])} />
        </Card>
      )}
    </>
  );
}

async function BalanceSheetCard({ to }: { to: string }) {
  const b = await balanceSheet(to);
  const { OPENING_NOT_SET, bankCheck } = await import("@/lib/books-reports");
  const bank = await bankCheck();
  const row = (label: string, v: number, strong = false) => [strong ? <b key="l">{label}</b> : label, strong ? <b key="v">{money(v)}</b> : money(v)];
  return (
    <Card title={`Balance sheet as of ${to}`} note={b.openingDate ? `Cash starts from your opening balance on ${b.openingDate}.` : "Set your opening cash balance under Settings so cash matches the bank."}>
      {/* Books deep check B-28: a red note while no opening balance is set; the bank balance compared, when typed */}
      {!b.openingDate && <p className="mb-3 text-sm font-bold text-[#C83A2F]" data-opening-not-set>{OPENING_NOT_SET}</p>}
      {bank && (
        <p className={`mb-3 text-sm ${bank.differenceCents ? "font-bold text-[#C83A2F]" : "text-muted"}`} data-bank-check>
          Bank balance on {bank.date}: {money(bank.bankCents)}. Cash in the books that day: {money(bank.booksCents)}. {bank.differenceCents ? `Difference: ${bank.differenceCents < 0 ? "-" : ""}${money(Math.abs(bank.differenceCents))}.` : "They match."}
        </p>
      )}
      <div className="grid gap-5 md:grid-cols-2" data-balance-sheet>
        <Table head={["Assets", ""]} empty="" minWidth={300} rows={[row("Cash", b.cash), row("Customers owe (open invoices)", b.ar), row("Equipment (book value)", b.equipment), row("Total assets", b.assets, true)]} />
        <Table head={["Liabilities and Equity", ""]} empty="" minWidth={300} rows={[row("Bills I owe", b.ap), row("Sales tax collected, not yet paid", b.taxPayable), row("Total liabilities", b.liabilities, true), row("Owner's equity", b.equity, true)]} />
      </div>
    </Card>
  );
}

async function Ledger({ from, to, expcat }: { from: string; to: string; expcat?: string }) {
  // Books Spec P5-3: from a report total to its entries (Expenses by Category, by the same rule as the report)
  const { expenseCategoryOf } = await import("@/lib/books-reports");
  const cat = expcat?.trim().slice(0, 120) || null;
  const entries = (await entriesBetween(from, to)).reverse().filter((e) => !cat || expenseCategoryOf(e) === cat);
  const ES = await import("@/lib/books-entry-status");
  const status = (await ES.entryStatusOn()) ? await ES.entryStatuses(entries) : null;
  return (
    <>
      <Steps steps={["Pick the dates and press Show these dates.", "Every money movement in that period is listed, newest first.", "Open a receipt with View, or a booking with its booking number.", "To fix a mistake, type the reason and press Fix: an opposite entry is added and both stay on record."]} />
      <RangeForm tab="ledger" from={from} to={to} />
      {cat && (
        <p className="mb-3 text-sm" data-ledger-drill>
          Showing only the {entries.length} {entries.length === 1 ? "entry" : "entries"} in &ldquo;{cat}&rdquo; ({money(entries.reduce((t, e) => t + e.amountCents, 0))}).{" "}
          <a className="font-bold text-navy underline" href={`/admin/bookkeeping?tab=ledger&from=${from}&to=${to}`}>Show All Entries</a>
        </p>
      )}
      <Card title={cat ? `Entries in ${cat} (${entries.length})` : `All entries (${entries.length})`} note="Every money movement. To fix a mistake, press Correct: a new entry with the opposite amount is added and both stay on record.">
        <EntryRows entries={entries} tab="ledger" correction={await correctionChoice()} status={status} />
      </Card>
    </>
  );
}

/** Admin handoff Phase 2 (Nov 27, 2026): Owner only. Live refunds and emailing invoices, once set in code. */
async function RefundSwitches() {
  const { currentStaff } = await import("@/lib/auth");
  const me = await currentStaff();
  if (me?.role !== "owner") return null;
  const s = await getSettings();
  const on = (v: unknown) => v === true || v === "true";
  const { SENSITIVE_SWITCHES } = await import("@/lib/switch-guard");
  const { SwitchConfirm } = await import("@/components/staff/SwitchConfirm");
  return (
    <Card title="Refunds and Invoice Emails (Owner)" note="These two used to be set in the code. Each starts exactly as it was.">
      <form action={A.saveRefundSwitchesAction} className="space-y-3" data-refund-switches>
        <div className="flex items-start gap-2 text-sm">
          <Segmented name="liveRefundsOn" defaultOn={on(s.liveRefundsOn)} ariaLabel="Live refunds" />
          <span>
            <b>Live refunds</b>: the Refund button on an order sends real money back to the customer&rsquo;s card (Stripe phone payments and Sola
            website payments). Off: refunds work only with the test (sandbox) keys. Turn it on only after the providers are set up and a test
            refund worked.
          </span>
        </div>
        {s.sensitiveSwitchGuard && !on(s.liveRefundsOn) && <SwitchConfirm sw="liveRefundsOn" label={SENSITIVE_SWITCHES.liveRefundsOn.label} phrase={shownPhrase(SENSITIVE_SWITCHES.liveRefundsOn.phrase, (s as Record<string, unknown>).guardPhraseStyle)} />}
        <div className="flex items-start gap-2 text-sm">
          <Segmented name="invoiceEmailOn" defaultOn={on(s.invoiceEmailOn)} ariaLabel="Email invoices to customers" />
          <span>
            <b>Email invoices to customers</b>: the &ldquo;Email to customer&rdquo; button on an invoice sends the customer a link to view and print it, in
            the wording you approved on Nov 15, 2026. Off: the button says it is turned off; the customer link can still be copied.
          </span>
        </div>
        <Save />
      </form>
    </Card>
  );
}

/** Books audit Dec 2, 2026 (parked, Abraham's open question): a cancelled booking's invoice. Owner only; a draft. */
async function CancelledInvoice() {
  const { currentStaff } = await import("@/lib/auth");
  const me = await currentStaff();
  if (me?.role !== "owner") return null;
  const v = String((await getSettings()).invoiceCancelledBooking ?? "asToday");
  const { cancelledWordsApproved, CANCELLED_BADGE_DRAFT } = await import("@/lib/invoices");
  const CANCELLED_INVOICE_APPROVED = await cancelledWordsApproved();
  return (
    <Card title="A Cancelled Booking's Invoice (Owner)" note="Cancelling a booking does not void its invoice. This sets what the customer's invoice shows after that.">
      <form action={A.saveCancelledInvoiceAction} className="space-y-3" data-cancelled-invoice>
        <label className="flex items-start gap-2 text-sm"><input type="radio" name="invoiceCancelledBooking" value="asToday" defaultChecked={!["nothingOwed", "voidCredit", "refundDue"].includes(v)} /><span><b>As today</b>: the invoice keeps its balance due and the Unpaid badge. <span className="text-xs font-bold text-muted">(Default)</span>{(!["nothingOwed", "voidCredit", "refundDue"].includes(v)) && <span className="ml-1 text-xs font-bold text-[#13895C]" data-on-now>(On Now)</span>}</span></label>
        <label className="flex items-start gap-2 text-sm"><input type="radio" name="invoiceCancelledBooking" value="nothingOwed" defaultChecked={v === "nothingOwed"} /><span><b>Nothing more owed</b>: balance due $0.00 and a grey &ldquo;{CANCELLED_BADGE_DRAFT}&rdquo; badge.{(v === "nothingOwed") && <span className="ml-1 text-xs font-bold text-[#13895C]" data-on-now>(On Now)</span>}</span></label>
        <label className="flex items-start gap-2 text-sm"><input type="radio" name="invoiceCancelledBooking" value="voidCredit" defaultChecked={v === "voidCredit"} /><span><b>Void with a credit note</b>: the invoice reads as void, with a credit note for any amount paid; balance due $0.00.{(v === "voidCredit") && <span className="ml-1 text-xs font-bold text-[#13895C]" data-on-now>(On Now)</span>}</span></label>
        <label className="flex items-start gap-2 text-sm"><input type="radio" name="invoiceCancelledBooking" value="refundDue" defaultChecked={v === "refundDue"} /><span><b>Refund due</b>: the grey badge, and the balance shows the refund due when money was paid.{(v === "refundDue") && <span className="ml-1 text-xs font-bold text-[#13895C]" data-on-now>(On Now)</span>}</span></label>
        <p className="text-xs text-muted">The customer statement follows the same choice.</p>
        {!CANCELLED_INVOICE_APPROVED && <p className="text-xs text-muted" data-cancelled-invoice-draft>Draft: the badge word is new wording for customers, so this changes nothing until Abraham approves it (Books Options, Document Words Approved: cancelled).</p>}
        <Save />
      </form>
      <form action={A.undoBooksSettingsAction} className="mt-2" data-undo-books="cancelled">
          <input type="hidden" name="page" value="cancelled" />
          <button className="text-sm font-bold underline">Undo the Last Change</button>
        </form>
    </Card>
  );
}

/** Q13 (built, Abraham's choice): tax ID numbers kept here, encrypted, Owner only (only while Books Options allows it). */
async function TaxIds({ show }: { show?: string }) {
  const T = await import("@/lib/books-tax-ids");
  if (!(await T.taxIdsOn())) return null;
  const me = await (await import("@/lib/auth")).currentStaff();
  if (me?.role !== "owner") return null;
  const list = await T.listTaxIds();
  const showId = Number(show);
  const shown = Number.isInteger(showId) && showId > 0 && list.some((x) => x.id === showId) ? await T.showTaxId(showId, me.userId) : null; // each view is logged
  return (
    <Card title="Tax ID Numbers" note="Kept encrypted. Only the last 4 digits show; Show is for the Owner and each time is in the Activity log.">
      <div data-tax-ids>
        <Table
          head={["Whose", "Type", "Number", "Show", "Retire"]}
          empty="No tax ID numbers kept here."
          minWidth={520}
          rows={list.map((x) => [
            x.name,
            x.typeLabel,
            x.retired ? <span key="r" className="text-muted">{x.masked} (retired)</span> : showId === x.id && shown ? <b key="s">{shown}</b> : x.masked,
            x.retired ? "—" : <Link key="l" className="text-navy underline" href={`/admin/bookkeeping?tab=settings&taxid=${x.id}`}>Show</Link>,
            x.retired ? "—" : <form key="f" action={A.retireTaxIdAction}><input type="hidden" name="id" value={x.id} /><ConfirmSubmit message="Retire this number? It stays on record as retired." className="text-xs font-bold text-[#C83A2F]">Retire</ConfirmSubmit></form>,
          ])}
        />
      </div>
      <form action={A.addTaxIdAction} className="mt-3 flex flex-wrap items-end gap-2" data-tax-id-form>
        <input name="name" placeholder="Business or person" aria-label="Whose number" className="input w-48" />
        <select name="type" aria-label="Type of number" className="input w-28" defaultValue="ein">
          <option value="ein">Employer Number</option>
          <option value="ssn">Social Security Number</option>
          <option value="itin">Individual Taxpayer Number</option>
        </select>
        <input name="number" placeholder="12-3456789" aria-label="Tax ID number" autoComplete="off" className="input w-36" />
        <Save />
      </form>
    </Card>
  );
}

async function SettingsTab({ categories, pct, fixed, days, openingCash, openingDate, termsDays }: { categories: (typeof schema.bookCategories.$inferSelect)[]; pct: string; fixed: string; days: string; openingCash: string; openingDate: string; termsDays: string }) {
  const confirmTyped = await (await import("@/lib/books-confirm")).confirmAgainOn();
  const locks = await db.select().from(schema.bookLocks).orderBy(desc(schema.bookLocks.month));
  const me = await (await import("@/lib/auth")).currentStaff(); // Undo the Last Change: Owner only
  return (
    <>
      <Steps steps={["Set the Sola card rate once, from the Sola agreement.", "Set the opening cash balance: the bank balance on the day you started using these books.", "Add or rename expense categories as needed. Turning one off hides it from new entries.", "After the accountant closes a month, lock it so nothing changes in it."]} />
      <Card title="Sola Rate and Reminders">
        <form action={A.saveBookSettingsAction} className="space-y-3">
          <Grid>
            <Field label="Sola Rate (%)" hint="For example 2.9."><input name="solaFeePercent" defaultValue={pct} className="input" /></Field>
            <Field label="Sola Fee per Payment ($)" hint="For example 0.30."><input name="solaFeeFixed" defaultValue={((Number(fixed) || 0) / 100).toFixed(2)} className="input" /></Field>
            <Field label="Remind Me This Many Days Before" hint="How early bills show under Reminders."><input name="bookReminderDays" type="number" defaultValue={days} className="input" /></Field>
            <Field label="Opening Cash Balance ($)" hint="The bank balance on the opening date. If the account was overdrawn, type it with a minus, for example -250.00."><input name="openingCash" defaultValue={((Number(openingCash) || 0) / 100).toFixed(2)} className="input" /></Field>
            <Field label="Opening Balance Date" hint="The day you started these books."><input type="date" name="openingDate" defaultValue={openingDate} className="input" /></Field>
            {(await (await import("@/lib/books-options")).booksOptionNow("booksChartLock")) === "afterApproval" && Boolean((await getSettings()).glChartApprovedOn) && (
              <Field label="Unlock the Opening Cash" hint="Locked after the accountant's approval: type unlock to change the opening cash or its date."><input name="unlock" className="input" data-opening-unlock /></Field>
            )}
            <Field label="Payment Terms for New Invoices (Days)" hint="Days the customer has to pay. 0 = due now."><input name="invoiceTermsDays" type="number" min={0} max={365} defaultValue={termsDays} className="input" data-invoice-terms-days /></Field>
          </Grid>
          <Save />
        </form>
        {me?.role === "owner" && <form action={A.undoBooksSettingsAction} className="mt-2" data-undo-books="settings">
          <input type="hidden" name="page" value="settings" />
          <button className="text-sm font-bold underline">Undo the Last Change</button>
        </form>}
      </Card>
      {/* item 72 (Dec 2, 2026): the aging buckets, the bank match days and the 1099 amount */}
      <BooksNumbersCard />
      {/* Books deep check (Dec 3, 2026): every open Books choice, today's behavior to start */}
      <BooksOptionsCard />
      <Card title="Expense Categories" note="Rename, turn off, or add categories. Categories are never deleted, so old entries keep theirs.">
        <form action={A.addCategoryAction} className="mb-4 flex flex-wrap items-end gap-3">
          <Field label="New Category"><input name="name" className="input" required /></Field>
          <Save label="Add" />
        </form>
        {(await (await import("@/lib/books-doc-categories")).docCategoriesChoice()) && (
          <form action={A.addDocCategoriesAction} className="mb-4" data-doc-categories-add>
            <button className="btn-ghost text-sm">Add the Documents' Categories ({(await import("@/lib/books-doc-categories")).DOC_CATEGORIES[(await (await import("@/lib/books-doc-categories")).docCategoriesChoice()) as "website"].join(", ")})</button>
          </form>
        )}
        <Table
          head={["Category", "In Use", "Rename or Turn on and Off"]}
          empty="—"
          minWidth={420}
          rows={categories.map((c) => [
            c.name,
            c.active ? "Yes" : "No",
            <form action={A.toggleCategoryAction} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="id" value={c.id} />
              <input name="rename" placeholder="New name" aria-label="New name" className="input w-40 py-1 text-xs" />
              <div className="text-xs"><Segmented name="active" defaultOn={c.active} ariaLabel="Active" /></div>
              <button className="text-xs font-bold text-navy">Save</button>
            </form>,
          ])}
        />
      </Card>
      <CloseYear />
      <Card title="Lock a Month" note="After a month is closed with your accountant, lock it: nothing dated in that month can be added. Corrections are dated in an open month.">
        <form action={A.lockMonthAction} className="mb-4 flex flex-wrap items-end gap-3">
          <Field label="Month"><input type="month" name="month" className="input" required /></Field>
          <Save label="Lock Month" />
        </form>
        {locks.length === 0 ? (
          <p className="text-sm">No months locked yet.</p>
        ) : (
          <Table
            head={["Month", "Status", "Change"]}
            empty=""
            minWidth={520}
            rows={locks.map((l) => [
              l.month,
              l.status === "locked" ? "Locked" : <span key="r">Reopened {l.reopenedAt ? <DualDate at={l.reopenedAt} /> : null}: {l.reopenReason ?? ""}</span>,
              l.status === "locked" ? (
                <form key="o" action={G.reopenMonthAction} className="flex gap-1"><input type="hidden" name="month" value={l.month} /><input name="reason" placeholder="Reason (Owner only)" aria-label="Reason to reopen" className="input w-44 py-1 text-xs" />{confirmTyped && <input name="typed" placeholder={l.month} aria-label={`Type ${l.month} to confirm`} className="input w-24 py-1 text-xs" data-typed-confirm />}<ConfirmSubmit message="Reopen this locked month? Entries dated in it can be added or changed again." className="text-xs font-bold text-[#C83A2F]">Reopen</ConfirmSubmit></form>
              ) : (
                <form key="l" action={G.reopenMonthAction}><input type="hidden" name="month" value={l.month} /><input type="hidden" name="relock" value="1" /><button className="text-xs font-bold text-navy">Lock Again</button></form>
              ),
            ])}
          />
        )}
      </Card>
    </>
  );
}

/** Books deep check (Abraham, Dec 2, 2026, 8:40 PM ET): the Books options. Owner only. */
async function BooksOptionsCard() {
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const { BOOKS_OPTIONS, accountantOkKeys, optionsForForm } = await import("@/lib/books-options");
  const initial = Object.fromEntries(BOOKS_OPTIONS.map((o) => [o.key, String(st[o.key] ?? "")]));
  // the town list shows the original list until the Owner changes it (B-08)
  if (!initial.booksCountyTownsAll) initial.booksCountyTownsAll = (await import("@/lib/books-settings")).formatCountyTowns((await import("@/lib/books")).COUNTY_TOWNS);
  return (
    <Card title="Books Options" note="Owner only. Every choice is listed; each starts at today's (marked Default), and the one in use is marked On Now. A choice that changes how tax is counted works only after you tick that the accountant said OK.">
      <BooksOptionsForm options={optionsForForm()} initial={initial} accountant={[...accountantOkKeys(st)]} />
      {/* Books deep check B-14: the Books files (receipts, certificates) as one zip, any time (Owner only) */}
      <a className="mt-3 inline-block text-sm font-bold text-navy underline" href="/api/admin/books/files-backup" data-books-files-backup>Download All Books Files (Zip)</a>
    </Card>
  );
}

/** Item 72 (new plan, Abraham, Dec 2, 2026): Bookkeeping numbers. Owner only; locked lists say why. */
async function BooksNumbersCard() {
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const year = Number(todayISO().slice(0, 4));
  return (
    <Card title="Bookkeeping Numbers" note="With nothing changed everything works as today.">
      <BooksNumbersForm
        initial={{ agingDays: agingDays(st).join(", "), matchDays: String(bankMatchDays(st)), amount1099: String(st.books1099Cents ?? "").trim() ? (Number(st.books1099Cents) / 100).toFixed(2) : "", accountantOk: String(st.books1099AccountantOk ?? "") === "yes", salesTaxFrequency: salesTaxFrequency(st), taxAccountantOk: String(st.booksTaxAccountantOk ?? "") === "yes", countyTowns: String(st.booksCountyTowns ?? "") }}
        law1099={(law1099Cents(year) / 100).toLocaleString()}
        periodLocked={(await (await import("@/lib/books-options")).booksOptionNow("booksTaxPeriodEdit")) === "shown"}
      />
      <p className="mt-3 text-sm text-muted" data-locked>Locked: the sales tax due day (the 20th) is set by New York State, and the entry kinds (income, expense, refund and the others) decide where money lands in the reports. Expense categories are edited below.</p>
    </Card>
  );
}

/** Item 71, Bookkeeping part (new plan, Abraham, Dec 2, 2026): the Owner's own bookkeeping reports. */
async function OwnBookReports({ from, to, group }: { from: string; to: string; group: "month" | "quarter" | "year" }) {
  const me = await (await import("@/lib/auth")).currentStaff();
  const { bookReportBases, customBookReports } = await import("@/lib/custom-book-reports");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const mine = customBookReports(st);
  const q = (id: string, f = "xlsx") => `/api/admin/books/export?report=custom-${id}&from=${from}&to=${to}&group=${group}&format=${f}`;
  const shown = mine.filter((r) => r.on);
  return (
    <Card title="Your Own Reports" note="Start from a report below and choose its columns and their order. The reports below stay as they are.">
      {shown.length > 0 && (
        <ul className="mb-4 divide-y divide-line" data-own-book-reports>
          {shown.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 py-2">
              <b className="min-w-[12rem]">{r.name}</b>
              <a className="text-navy underline" href={q(r.id)}>Excel</a>
              <a className="text-navy underline" href={q(r.id, "csv")}>CSV</a>
            </li>
          ))}
        </ul>
      )}
      {me?.role === "owner" && (
        <CustomReportsEditor
          initial={mine.map((r) => ({ ...r, status: "", roles: ["owner"] }))}
          bases={await bookReportBases(todayISO())}
          statuses={[]}
          roleNames={{}}
          books={{ save: saveCustomBookReportsAction as never, undo: undoCustomBookReportsAction }}
        />
      )}
    </Card>
  );
}
