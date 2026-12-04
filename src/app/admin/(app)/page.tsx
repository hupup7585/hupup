import InboxCard from "./InboxCard";
import TodayOpsCard from "./TodayOpsCard";
import CertificateMissing from "@/components/CertificateMissing";
import FailedTextsCard from "./FailedTextsCard";
import PaymentExceptionsCard from "./PaymentExceptionsCard";
import JobHealthCard from "./JobHealthCard";
import InboundQuietWarning from "./InboundQuietWarning";
import SearchBar from "@/components/SearchBar";
import { Download, Trophy } from "lucide-react";
import { requireOwner } from "@/lib/auth";
import MyTasksCard from "@/components/MyTasksCard";
import StaffGreeting from "@/components/StaffGreeting";
import SectionNotActive from "@/components/SectionNotActive";
import { safeSection } from "@/lib/safe-section";
import NotActive from "@/components/NotActive";
import Link from "next/link";
import { kpis, leaderboard, listOrders, todaysRuns, weeklyRevenue, channelSplit } from "@/lib/admin-queries";
import { addDays, endOfMonth, shortDate, startOfMonth, startOfWeek, todayISO } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { StatusBadge } from "@/components/StatusBadge";
import { orderNumber } from "@/lib/orders";
import DualDate, { HebrewDay } from "@/components/DualDate";
import { dualDate } from "@/lib/dual-date";
import { callAnalytics } from "@/lib/call-analytics";
import CallsCard from "./CallsCard";
import StaffCallsCard from "./StaffCallsCard";
import CallbacksCard from "./CallbacksCard";
import JourneyCard from "./JourneyCard";
import VisitsCard from "./VisitsCard";
import { journeyStats } from "@/lib/call-journey";
import { solaMissing } from "@/lib/sola";
import { orderPath } from "@/lib/order-path";
import { payState } from "@/lib/pay-label";

/** The period buttons; their names come from Settings > Wording, Dashboard words. */
const RANGES = { week: "week", month: "month", year: "year" } as const;
const rangeName = (r: Range) => word(`dashboard.${r}`);
type Range = keyof typeof RANGES;

function rangeDates(r: Range, today: string): [string, string] {
  if (r === "week") return [startOfWeek(today), addDays(startOfWeek(today), 6)];
  if (r === "year") return [today.slice(0, 4) + "-01-01", today.slice(0, 4) + "-12-31"];
  return [startOfMonth(today), endOfMonth(today)];
}

function delta(cur: number, prev: number) {
  if (!prev) return cur ? "New this period" : "—";
  const pct = Math.round(((cur - prev) / prev) * 100);
  return `${pct >= 0 ? "▲" : "▼"} ${Math.abs(pct)}% vs previous`;
}

import { word } from "@/lib/customer-words";
import { titleCase } from "@/lib/title-case";
import { getSettings } from "@/lib/settings";
import { DASHBOARD_CARDS, OPT_IN_CARDS, cardsFor, dashboardCardsOff, dashboardCardsOptIn, dashboardPerUser, type DashboardCard, type OptInCard } from "@/lib/dashboard-cards";
import { InventoryProblemsCard, MoneyProblemsCard, OfficeQueueCard, QuotesWaitingCard, StockConflictsCard } from "./ProblemCards";
import { saveDashboardCardsAction } from "./dashboard-cards-actions";

/** WF-4.1: may this person see the Dashboard's sales and money figures? */
async function staffMoneyOk(staff: { userId: number | null; role: string }) {
  if (staff.role === "owner") return true;
  return (await import("@/lib/staff-perms")).can(staff as never, "action:dashboardMoney");
}
const EMPTY_KPIS = { revenue: 0, prevRevenue: 0, orders: 0, prevOrders: 0 } as unknown as Awaited<ReturnType<typeof kpis>>;

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ range?: string; cardsSaved?: string; category?: string; staff?: string; channel?: string; status?: string; zone?: string }> }) {
  await (await import("@/lib/customer-words")).loadWords(); // the status names and Dashboard words in the Owner's words (Settings > Wording)
  const staff = await requireOwner("/admin"); // Owner only (finances, catalog, hotline prompts)
  await (await import("@/lib/sola-sweep")).sweepSoon("Dashboard opened"); // Abraham, Nov 29, 2026, 7:12 PM
  const sp = await searchParams;
  const range: Range = (sp.range as Range) in RANGES ? (sp.range as Range) : "month";
  const today = todayISO();
  const [from, to] = rangeDates(range, today);
  // New plan WF-4.1-7: the Owner's Dashboard filters, only while dashboardFiltersOn is on (Off = none, as today)
  const dfl = await import("@/lib/dashboard-filters");
  const filtersOn = dfl.dashboardFiltersOn((await getSettings()) as unknown as Record<string, unknown>);
  const flt = filtersOn ? dfl.parseDashFilter(sp) : {};
  const fq = dfl.filterQuery(flt);
  const filterLists = filtersOn ? await dashFilterLists() : { cats: [], people: [], zones: [] as string[] };
  const [k, runs, weeks, board, split, upcoming, calls, journey] = await Promise.all([
    staffMoneyOk(staff).then((ok) => (ok ? kpis(from, to, flt) : EMPTY_KPIS)),
    todaysRuns(today),
    staffMoneyOk(staff).then((ok) => (ok ? weeklyRevenue(today) : [])),
    staffMoneyOk(staff).then((ok) => (ok ? leaderboard(from, to, 6, flt) : [])),
    staffMoneyOk(staff).then((ok) => (ok ? channelSplit(from, to, flt) : [])),
    // Deep check Nov 30 17:58 D3: the next 8 open orders (soonest first), not the 8 furthest off
    listOrders({ status: "OPEN", from: today, limit: 8, soonestFirst: true }),
    safeSection("call analytics", callAnalytics(range === "week" ? 7 : range === "year" ? 365 : 30)),
    safeSection("caller journeys", journeyStats(range === "week" ? 7 : range === "year" ? 365 : 30)),
  ]);
  // New plan WF-4.1 (Website-First p.5, Dec 3, 2026): "dashboard cards must respect each user's permissions". The Owner
  // sees every card, as today. Someone else the Owner let open the Dashboard sees the sales and money cards only with the
  // tick "Dashboard: Sales and Money Figures", and the CSV download only with Books; checked here on the server, so a
  // hidden card's figures are never sent to the browser
  const { can } = await import("@/lib/staff-perms");
  const moneyOk = staff.role === "owner" || (await can(staff, "action:dashboardMoney"));
  const csvOk = staff.role === "owner" || (await (await import("@/lib/books")).canUseBooks(staff));
  // decided item A13 (Off): with per-user layouts on, each person's own Cards Shown
  const mine0 = cardsFor((await getSettings()) as unknown as Record<string, unknown>, staff.userId);
  // New plan A378 (Dec 3, 2026, Off): a ready Cards Shown for this role, unless the person saved their own
  const preset = mine0.own ? null : (await import("@/lib/calendar-reports")).presetFor((await getSettings()) as unknown as Record<string, unknown>, staff.role, Object.keys(DASHBOARD_CARDS), Object.keys(OPT_IN_CARDS));
  const mine = preset ? { ...preset, own: false } : mine0;
  const off = dashboardCardsOff(mine.off);
  if (!moneyOk) for (const c of ["numbers", "charts"] as DashboardCard[]) off.add(c);
  const cap = (await import("@/lib/pay-label")).payStateOpts((await getSettings()) as unknown as Record<string, unknown>, staff.role); // Card statuses and PA-13: Admin settings, as today by default // the cards the Owner switched off
  const on = (c: DashboardCard) => !off.has(c);
  const optIn = dashboardCardsOptIn(mine.optIn); // new plan WF-4.1: off until ticked
  const onOpt = (c: OptInCard) => optIn.has(c) && (c !== "moneyProblems" || moneyOk);
  const staffCalls = ((await getSettings()) as { callStatsMore?: unknown }).callStatsMore === true ? await safeSection("staff calls", (await import("@/lib/call-analytics")).staffCallStats(range === "week" ? 7 : range === "year" ? 365 : 30)) : null;
  // P-B (Admin "phoneCallbackOffer", off): the call back list, shown while the switch is on or anyone is still waiting
  const cbMod = await import("@/lib/callback-list");
  const cbRows = await cbMod.callbackList().catch(() => []);
  const cbShow = ((await getSettings()) as { phoneCallbackOffer?: unknown }).phoneCallbackOffer === true || cbRows.length > 0;
  const cbPaused = cbShow ? cbMod.callbackPaused((await getSettings()) as unknown as Record<string, unknown>) : false;
  const thisWeek = startOfWeek(today);
  const solaGaps = solaMissing();
  const maxWeek = Math.max(1, ...weeks.map((w) => Math.max(w.phone, w.pos)));
  const maxBoard = Math.max(1, ...board.map((b) => b.cents));
  const phone = split.find((s) => s.channel === "PHONE");
  const pos = split.find((s) => s.channel === "POS");

  return (
    <div className="w-full" data-dashboard>
      {solaGaps.length > 0 && (
        // Nov 24, 2026: online payments off until both Sola settings are in Vercel
        <div role="alert" className="mb-4 rounded-xl border-2 border-[#b3261e] bg-[#ffe6e4] p-4 text-[#b3261e]" data-sola-warning>
          <p className="font-black">Online card payments are off.</p>
          <p className="mt-1 text-sm font-semibold">
            Missing in Vercel: {solaGaps.join(" and ")}.
            {solaGaps.includes("SOLA_PAYMENTSITE_NAME") ? " Customers see \u201cOnline payment is not available right now. Please call us.\u201d instead of the card page." : ""}
            {solaGaps.includes("SOLA_WEBHOOK_PIN") ? " No order is marked paid from Sola until the PIN is added." : ""}
          </p>
        </div>
      )}
      <SearchBar />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <StaffGreeting staff={staff} />
        <div className="flex flex-wrap gap-2">
          {(Object.keys(RANGES) as Range[]).map((r) => (
            <Link key={r} href={`/admin?range=${r}${fq}`} className={`pill rounded-full border text-sm font-semibold ${r === range ? "border-transparent bg-[#D3E7F8] text-navy" : "border-line bg-white hover:bg-bg"}`} data-range-chip aria-current={r === range ? "page" : undefined}>
              {rangeName(r)}
            </Link>
          ))}
          {csvOk && <a href={`/api/admin/orders.csv?from=${from}&to=${to}${dfl.isFiltered(flt) ? `&dash=1${fq}` : ""}`} className="btn-ghost" data-dashboard-csv><Download className="inline-block h-4 w-4 align-[-0.15em]" strokeWidth={2} aria-hidden /> Download CSV</a>}
        </div>
      </div>
      {filtersOn && (
        <form method="get" action="/admin" className="mb-6 flex flex-wrap items-end gap-2 rounded-xl border border-line bg-white p-3" data-dashboard-filters>
          <input type="hidden" name="range" value={range} />
          <label className="text-xs font-semibold text-muted">Item Category
            <select name="category" aria-label="Item Category" defaultValue={flt.category ?? ""} className="input mt-1 block">
              <option value="">All</option>
              {filterLists.cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-muted">Placed By
            <select name="staff" aria-label="Placed By" defaultValue={flt.staff ?? ""} className="input mt-1 block">
              <option value="">Anyone</option>
              {filterLists.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-muted">How It Came In
            <select name="channel" aria-label="How It Came In" defaultValue={flt.channel ?? ""} className="input mt-1 block">
              <option value="">All</option>
              {(Object.keys(dfl.CHANNEL_LABEL) as (keyof typeof dfl.CHANNEL_LABEL)[]).map((c) => <option key={c} value={c}>{dfl.CHANNEL_LABEL[c]}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-muted">Status
            <select name="status" aria-label="Status" defaultValue={flt.status ?? ""} className="input mt-1 block">
              <option value="">All Booked</option>
              {dfl.FILTER_STATUSES.map((st) => <option key={st} value={st}>{titleCase(word(`status.${st}`))}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-muted">Delivery Area
            <select name="zone" aria-label="Delivery Area" defaultValue={flt.zone ?? ""} className="input mt-1 block">
              <option value="">All</option>
              {filterLists.zones.map((z) => <option key={z} value={z}>{dfl.zoneLabel(z)}</option>)}
            </select>
          </label>
          <button type="submit" className="btn-ghost">Apply Filters</button>
          {dfl.isFiltered(flt) && <Link href={`/admin?range=${range}`} className="text-sm font-semibold underline" data-clear-filters>Clear Filters</Link>}
        </form>
      )}

      {on("tasks") && <MyTasksCard staff={staff} />}
      {on("inbox") && <InboxCard role={staff.role} />}
      {on("failedTexts") && <FailedTextsCard />}
      <PaymentExceptionsCard />{/* Website-First p5: only with Payment Exceptions List On (Off = nothing shows or runs) */}
      {onOpt("inventoryProblems") && <InventoryProblemsCard today={today} />}
      <StockConflictsCard today={today} />{/* Main proof 4, A253-A255 and A335: only while stockConflictListOn or lateReturnsOn is on */}
      {onOpt("moneyProblems") && <MoneyProblemsCard today={today} />}
      {(await (await import("@/lib/setting-scope")).settingHere("dashboardJobHealth", { channel: "admin" })) === true && <JobHealthCard />}
      <InboundQuietWarning />
      {onOpt("officeQueue") && <OfficeQueueCard staff={staff} today={today} />}
      {onOpt("quotesWaiting") && csvOk && <QuotesWaitingCard today={today} />}
      {onOpt("todayOps") && <TodayOpsCard today={today} />}
      <NotActive k="sms" />
      <NotActive k="payments" />

      {on("numbers") && <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="card p-5">
          <div className="text-sm font-semibold text-muted">{word("dashboard.revenue")}</div>
          <div className="my-1 text-3xl font-black">{formatMoney(k.revenue)}</div>
          <div className="text-sm font-bold text-mint">{delta(k.revenue, k.prevRevenue)}</div>
        </div>
        <div className="card p-5">
          <div className="text-sm font-semibold text-muted">{word("dashboard.orders")}</div>
          <div className="my-1 text-3xl font-black">{k.orders}</div>
          <div className="text-sm text-muted">
            {k.pendingCount ? `+ ${k.pendingCount} awaiting payment (${formatMoney(k.pendingCents)})` : delta(k.orders, k.prevOrders)}
          </div>
        </div>
        <div className="card p-5">
          <div className="text-sm font-semibold text-muted">{word("dashboard.fleet")}</div>
          <div className="my-1 text-3xl font-black">{Math.round(k.utilization * 100)}%</div>
          <div className="text-sm text-muted">of unit-days booked</div>
        </div>
        <Link href={`/admin/calendar?day=${today}`} className="card p-5 hover:border-sky">
          <div className="text-sm font-semibold text-muted">{word("dashboard.today")}</div>
          <div className="my-1 text-3xl font-black">
            {runs.deliveries} / {runs.pickups}
          </div>
          <div className="text-sm text-muted">deliveries / pickups →</div>
        </Link>
      </div>}

      {on("charts") && <div className="mb-5 grid gap-5 lg:grid-cols-[1.6fr_1fr]">
        <div className="card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-bold">{word("dashboard.revenueWeeks")} <span className="text-xs font-semibold text-muted">(faded = upcoming)</span></h2>
            <div className="flex gap-3 text-xs font-semibold text-muted">
              <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-sky" />Phone {phone ? `· ${phone.n}` : ""}</span>
              <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-coral" />In person (POS) {pos ? `· ${pos.n}` : ""}</span>
            </div>
          </div>
          <div className="flex h-52 items-end gap-2 border-b border-line sm:gap-4">
            {weeks.map((w) => (
              <div key={w.week} className="flex h-full flex-1 items-end gap-1" title={`Week of ${dualDate(w.week, "short")}: phone ${formatMoney(w.phone)}, POS ${formatMoney(w.pos)}`}>
                <div className={`flex-1 rounded-t-md bg-sky ${w.week > thisWeek ? "opacity-50" : ""}`} style={{ height: `${(w.phone / maxWeek) * 100}%`, minHeight: w.phone ? 4 : 0 }} />
                <div className={`flex-1 rounded-t-md bg-coral ${w.week > thisWeek ? "opacity-50" : ""}`} style={{ height: `${(w.pos / maxWeek) * 100}%`, minHeight: w.pos ? 4 : 0 }} />
              </div>
            ))}
          </div>
          <div className="mt-1.5 flex gap-2 text-[11px] text-muted sm:gap-4">
            {weeks.map((w) => (
              <span key={w.week} className={`flex-1 text-center ${w.week === thisWeek ? "font-bold text-navy" : ""}`}>{w.week === thisWeek ? "This wk" : shortDate(w.week).replace(/^\w+, /, "")}<HebrewDay yi iso={w.week} className="block" /></span>
            ))}
          </div>
        </div>

        <div className="card p-5">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-lg font-bold"><Trophy className="inline-block h-4 w-4 align-[-0.15em]" strokeWidth={2} aria-hidden /> {word("dashboard.leaderboard")}</h2>
            <span className="text-xs font-semibold text-muted">by revenue · {rangeName(range).toLowerCase()}</span>
          </div>
          {board.length === 0 && <p className="py-8 text-center text-muted">No booked orders in this period yet.</p>}
          {/* New plan A380 (Dec 3, 2026, Off): the chart numbers as a file to send on */}
          {(await import("@/lib/calendar-reports")).chartShareOn((await getSettings()) as unknown as Record<string, unknown>) && (
            <p className="mt-2 flex gap-3 text-xs" data-chart-share>
              <a className="text-navy underline" href={`/api/admin/chart-data?chart=weeks`} download>Download Revenue by Week</a>
              <a className="text-navy underline" href={`/api/admin/chart-data?chart=board&from=${from}&to=${to}`} download>Download Leaderboard</a>
            </p>
          )}
          {board.map((b, i) => (
            <div key={b.id} className="flex items-center gap-3 border-b border-line py-2.5 last:border-0">
              <div className={`grid h-7 w-7 place-items-center rounded-lg text-sm font-black ${i === 0 ? "bg-sun" : "bg-bg"}`}>{i + 1}</div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-bold">{b.name}</div>
                <div className="text-xs text-muted">
                  {b.bookings} booking{b.bookings === 1 ? "" : "s"} · {formatMoney(b.cents)}
                </div>
              </div>
              <div className="h-2 w-20 overflow-hidden rounded-full bg-bg">
                <div className="h-full bg-coral" style={{ width: `${(b.cents / maxBoard) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>}

      {!on("calls") ? null : calls.ok ? <CallsCard a={calls.value} periodLabel={range === "week" ? "Last 7 days" : range === "year" ? "Last 365 days" : "Last 30 days"} /> : <SectionNotActive title="Hotline Calls" reason={calls.reason} />}
      {/* New plan (Rental spec 10.2, #26-28): staff call statistics, Admin "callStatsMore" (off by default) */}
      {cbShow ? <CallbacksCard rows={cbRows} paused={cbPaused} lineName={(k) => (k === "4" ? "Customer Service" : `Line ${k}`)} /> : null}
      {on("calls") && staffCalls?.ok ? <StaffCallsCard s={staffCalls.value} periodLabel={range === "week" ? "Last 7 days" : range === "year" ? "Last 365 days" : "Last 30 days"} /> : null}
      <VisitsCard days={range === "week" ? 7 : range === "year" ? 365 : 30} periodLabel={range === "week" ? "Last 7 days" : range === "year" ? "Last 365 days" : "Last 30 days"} />
      {!on("journey") ? null : journey.ok ? <JourneyCard j={journey.value} periodLabel={range === "week" ? "Last 7 days" : range === "year" ? "Last 365 days" : "Last 30 days"} /> : <SectionNotActive title="What Callers Ask For" reason={journey.reason} />}

      {on("upcoming") && <div className="card overflow-x-auto p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">{word("dashboard.upcoming")}</h2>
          <Link href="/admin/orders" className="text-sm font-bold text-navy underline-offset-2 hover:underline">All Orders →</Link>
        </div>
        {upcoming.length === 0 ? (
          <p className="py-8 text-center text-muted">No upcoming orders.</p>
        ) : (
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr>
                <th className="th">Order Number</th><th className="th">Customer</th><th className="th">Event Date</th>
                <th className="th">Items</th><th className="th">Channel</th><th className="th">Total</th><th className="th">Status</th>
              </tr>
            </thead>
            <tbody>
              {upcoming.map((o) => (
                <tr key={o.id} className="hover:bg-bg">
                  <td className="td font-bold"><Link href={orderPath(o.id)}>{orderNumber(o.id)}</Link></td>
                  <td className="td">{o.customer_name ?? "—"}<div className="text-xs text-muted">{formatPhone(o.customer_phone)}</div></td>
                  <td className="td whitespace-nowrap"><DualDate yi iso={o.event_date} style="short" /> <span className="text-muted">→ pickup <DualDate yi iso={o.pickup_date} style="short" /></span></td>
                  <td className="td">{o.items}</td>
                  <td className="td">{o.channel === "PHONE" ? "Phone" : o.channel === "WEB" ? "Website" : "In person"}</td>
                  <td className="td font-bold">{formatMoney(o.total_cents ?? o.subtotal_cents)}<div className={`text-xs font-normal ${payState({ totalCents: o.total_cents, subtotalCents: o.subtotal_cents, paidCents: o.paid_cents, paymentResult: o.payment_result }).declined ? "font-bold text-coral-dark" : "text-muted"}`}>{payState({ totalCents: o.total_cents, subtotalCents: o.subtotal_cents, paidCents: o.paid_cents, paymentResult: o.payment_result }, cap).state}</div></td>
                  <td className="td"><StatusBadge status={o.status} paidCents={o.paid_cents} paymentResult={o.payment_result} solaRefNum={(o as { sola_ref_num?: string | null }).sola_ref_num ?? null} /><CertificateMissing o={{ taxExempt: (o as { tax_exempt?: boolean }).tax_exempt, exemptFileId: (o as { exempt_file_id?: number | null }).exempt_file_id }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>}

      {/* Settings plan step 4 (the Dashboard is Owner only): a tick per card */}
      <details className="card mt-6 p-4" data-dashboard-cards open={sp.cardsSaved === "1" || undefined}>
        <summary className="cursor-pointer font-bold">Cards Shown{off.size ? ` (${off.size} Hidden)` : ""}</summary>
        <p className="mt-1 text-sm text-muted">Tick the cards you want on the Dashboard. An unticked card is hidden (nothing is deleted). Warnings always show.{dashboardPerUser((await getSettings()) as unknown as Record<string, unknown>) && <span data-dashboard-own> These are your own cards; everyone else keeps theirs.</span>}{sp.cardsSaved === "1" && <b className="ml-1 text-navy" data-cards-saved>Saved.</b>}</p>
        <form action={saveDashboardCardsAction} className="mt-3">
          <div className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
            {(Object.entries(DASHBOARD_CARDS) as [DashboardCard, string][]).map(([c, label]) => (
              <label key={c} className="flex items-center gap-2">
                <input type="checkbox" name="card" value={c} defaultChecked={on(c)} data-dashboard-card={c} />
                {label}
              </label>
            ))}
            {(Object.entries(OPT_IN_CARDS) as [OptInCard, string][]).map(([c, label]) => (
              <label key={c} className="flex items-center gap-2">
                <input type="checkbox" name="card" value={c} defaultChecked={optIn.has(c)} data-dashboard-card={c} />
                {label}
              </label>
            ))}
          </div>
          <button className="btn mt-3" type="submit">Save Cards Shown</button>
        </form>
      </details>
    </div>
  );
}

/** WF-4.1-7: the category and staff lists for the Dashboard filters (only read while the switch is on). */
async function dashFilterLists() {
  const { db, schema } = await import("@/lib/db");
  const { asc } = await import("drizzle-orm");
  const cats = await db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories).orderBy(asc(schema.categories.sortOrder), asc(schema.categories.name));
  const people = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers).orderBy(asc(schema.adminUsers.name));
  // audit (Dec 3, 2026): the delivery areas as saved on orders (map names), not fixed codes
  const { sql } = await import("drizzle-orm");
  const zones = ((await db.execute(sql`SELECT DISTINCT delivery_zone AS z FROM orders WHERE delivery_zone IS NOT NULL AND delivery_zone <> '' ORDER BY 1 LIMIT 60`)).rows as { z: string }[]).map((r) => r.z);
  return { cats, people, zones };
}
