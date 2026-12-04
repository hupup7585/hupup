import ConfirmSubmit from "@/components/ConfirmSubmit";
import { Card, Save, Table, money } from "./ui";
import * as A from "./actions";

/* New-plan items approved Dec 3, 2026, 2:52 PM ET. Each card shows only when its Books Option is on (Off to start). */

const BTN = "text-xs font-bold text-navy underline";

/** A439, A440, A444: the draft document words waiting for Abraham (shown while any of those options is chosen). */
export async function DocumentWords() {
  const { booksOptionNow } = await import("@/lib/books-options");
  const D = await import("@/lib/books-documents");
  const I = await import("@/lib/invoices");
  const cancelledChoice = String((await (await import("@/lib/settings")).getSettings()).invoiceCancelledBooking ?? "asToday");
  const phoneWord = await (await import("@/lib/books-options")).phoneCardWordNow();
  const chosen = [(await booksOptionNow("booksDocEventInfo")) === "shown" && "event", (await booksOptionNow("booksDocSender")) === "shown" && "sender", (await booksOptionNow("booksDocNamedTerms")) === "shown" && "terms", (await booksOptionNow("booksDocLanguage")) || "", cancelledChoice !== "asToday" && "cancelled", (await booksOptionNow("booksInvoiceTermsLine")) === "show" && "termsline", phoneWord && "phonecard"].filter(Boolean) as string[];
  if (!chosen.length) return null;
  const approved = new Set(D.parseApproved(await booksOptionNow("booksDocWordsApproved")).groups as string[]);
  const rows: [string, string, string][] = [];
  if (chosen.includes("event")) rows.push(["event", D.DOC_DRAFT_WORDS.event.guests, D.DOC_DRAFT_WORDS.event.eventType]);
  if (chosen.includes("sender")) rows.push(["sender", D.DOC_DRAFT_WORDS.sender.preparedBy, ""]);
  if (chosen.includes("terms")) rows.push(["terms", D.DOC_DRAFT_WORDS.terms.termsNet, D.DOC_DRAFT_WORDS.terms.termsReceipt]);
  for (const l of ["es", "fr"] as const) if (chosen.includes(l)) for (const [k, v] of Object.entries(D.DOC_TRANSLATIONS[l])) rows.push([l, k, v]);
  if (chosen.includes("cancelled")) rows.push(["cancelled", I.CANCELLED_BADGE_DRAFT, I.CANCELLED_VOID_BADGE_DRAFT], ["cancelled", I.CANCELLED_CREDIT_NOTE_DRAFT, I.CANCELLED_REFUND_DUE_DRAFT]);
  if (chosen.includes("termsline")) rows.push(["termsline", I.INVOICE_TERMS_LINE_DRAFT, ""]);
  if (chosen.includes("phonecard")) rows.push(["phonecard", phoneWord, ""]);
  return (
    <Card title="Document Words" note="The draft words for the document options you chose. They show on documents only once their group is in Books Options, Document Words Approved (event, sender, terms, es, fr, cancelled, termsline, phonecard).">
      <div data-document-words>
        <Table head={["Group", "Words or Key", "Words", "Approved"]} empty="" minWidth={520} rows={rows.map((r) => [r[0], r[1], r[2], approved.has(r[0]) ? "Yes" : "Draft"])} />
      </div>
    </Card>
  );
}

/** A442: a document's own lines (shown on the document's Admin page when custom fields are on). */
export async function DocFieldsForm({ invoiceId }: { invoiceId: number }) {
  const { booksOptionNow } = await import("@/lib/books-options");
  if ((await booksOptionNow("booksDocCustomFields")) === "") return null;
  const lines = await (await import("@/lib/books-documents")).docFields(invoiceId);
  return (
    <form action={A.saveDocFieldsAction} className="card mt-4 space-y-2 p-4 print:hidden" data-doc-fields-form>
      <input type="hidden" name="invoiceId" value={invoiceId} />
      <label className="block text-sm font-bold" htmlFor="doc-fields">Custom Fields on This Document</label>
      <textarea id="doc-fields" name="lines" rows={3} defaultValue={lines.map((l) => `${l.label}: ${l.value}`).join("\n")} placeholder="PO: 4471" className="input w-full" />
      <Save />
    </form>
  );
}

/** CR-B161, CR-B165: limits, this month's usage, alerts and the monthly review. CR-B164: the cost packets. */
export async function ServiceCosts({ today }: { today: string }) {
  const C = await import("@/lib/books-service-costs");
  const usageOn = await C.usageAlertsOn();
  const packetsOn = await C.costPacketsShown();
  if (!usageOn && !packetsOn) return null;
  const { db, schema } = await import("@/lib/db");
  const services = await db.select().from(schema.paidServices);
  const meters = new Map((await C.meters()).map((m) => [m.serviceId, m]));
  const month = today.slice(0, 7);
  const report = usageOn ? await C.usageReport(month) : [];
  const reviewed = usageOn ? await C.reviewedOn(month) : null;
  const packets = packetsOn ? await C.costPackets() : [];
  return (
    <>
      {usageOn && (
        <Card title={`Paid Service Usage for ${month}`} note="Each service's monthly limit (a spend limit in dollars or a quota like texts or minutes), this month's usage as typed in, and the alert level reached. Nothing is bought or changed at any service.">
          <div data-service-usage>
            <Table
              head={["Service", "Billed For", "Used", "Limit", "Percent", "Alert"]}
              empty="No limits set yet: set one below."
              minWidth={600}
              rows={report.map((r) => [r.name, C.BILLED_FOR[r.billedFor], r.used === null ? "Not typed in" : String(r.used), `${r.limit} ${r.unit}`, r.percent === null ? "—" : `${r.percent}%`, r.level === null ? "—" : <b key="l" className="text-[#C83A2F]">{r.level}%</b>])}
            />
          </div>
          <form action={A.recordServiceUsageAction} className="mt-3 flex flex-wrap items-end gap-2" data-service-usage-form>
            <select name="serviceId" aria-label="Service" className="input w-48">{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <input name="month" defaultValue={month} aria-label="Month" className="input w-28" />
            <input name="used" placeholder="Used, like 780" aria-label="Used this month" className="input w-36" />
            <Save label="Save Usage" />
          </form>
          <form action={A.markUsageReviewedAction} className="mt-3 flex items-center gap-2" data-usage-review>
            <input type="hidden" name="month" value={month} />
            {reviewed ? <span className="text-sm">Monthly usage review done on {reviewed.toLocaleDateString("en-CA", { timeZone: "America/New_York" })}.</span> : <Save label="Mark This Month's Usage Review Done" />}
          </form>
        </Card>
      )}
      <Card title="Limits and Costs per Paid Service" note="Owner only. The limit is what the alerts count against; base fee, rate per order and free tier make the cost approval packet.">
        <div className="space-y-2" data-service-meters>
          {services.map((s) => {
            const m = meters.get(s.id);
            return (
              <form key={s.id} action={A.saveServiceMeterAction} className="flex flex-wrap items-end gap-2 border-b border-line pb-2">
                <input type="hidden" name="serviceId" value={s.id} />
                <span className="w-40 text-sm font-bold">{s.name}</span>
                <input name="limit" defaultValue={m?.limit ? String(m.limit) : ""} placeholder="Limit" aria-label={`${s.name} monthly limit`} className="input w-24" />
                <input name="unit" defaultValue={m?.unit ?? "dollars"} aria-label={`${s.name} limit unit`} className="input w-24" />
                <select name="billedFor" defaultValue={m?.billedFor ?? "both"} aria-label={`${s.name} billed for`} className="input w-48">{Object.entries(C.BILLED_FOR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                <input name="base" defaultValue={m ? (m.baseCents / 100).toFixed(2) : ""} placeholder="Base fee" aria-label={`${s.name} base fee`} className="input w-24" />
                <input name="perOrder" defaultValue={m ? (m.perOrderCents / 100).toFixed(2) : ""} placeholder="Per order" aria-label={`${s.name} rate per order`} className="input w-24" />
                <input name="freeOrders" defaultValue={m ? String(m.freeOrders) : ""} placeholder="Free orders" aria-label={`${s.name} free orders a month`} className="input w-24" />
                <input name="privacy" defaultValue={m?.privacy ?? ""} placeholder="Privacy" aria-label={`${s.name} privacy`} className="input w-48" />
                <Save />
              </form>
            );
          })}
        </div>
      </Card>
      {packetsOn && (
        <Card title="Cost Approval Packets" note="For the Owner's approval before any paid service is turned on: the monthly cost at each order count (Books Options, Cost Packet Order Counts) is the base fee plus the rate for each order over the free tier. Print this page to keep a copy.">
          <div data-cost-packets>
            <Table
              head={["Service", "Plan and Price", "Base Fee", "Per Order", "Free Orders", ...(packets[0]?.scenarios ?? []).map((x) => `${x.orders.toLocaleString("en-US")} Orders`), "Overage", "Cancellation", "Privacy"]}
              empty="No paid services listed."
              minWidth={1100}
              rows={packets.map((p) => [p.name, [p.plan, p.price].filter(Boolean).join(", ") || "—", money(p.baseCents), money(p.perOrderCents), String(p.freeOrders), ...p.scenarios.map((x) => money(x.cents)), p.overage || "—", p.cancellation || "—", p.privacy || "—"])}
            />
          </div>
        </Card>
      )}
    </>
  );
}

/** A100: gift cards still to be used (only when gift cards are taxed when used). */
export async function GiftCards({ to }: { to: string }) {
  const G = await import("@/lib/books-gift-cards");
  if (!(await G.giftAtRedemption())) return null;
  const b = await G.giftCardBalance(to);
  const twice = await G.possibleDoubleCounts(to); // Books audit Dec 4: read only, for the accountant's question
  return (
    <Card title="Gift Cards" note={`Up to ${to}. Money in under the category ${G.GIFT_SALE_CATEGORY} is not in the sales tax report; a booking paid with a gift card (payment method gift card) has its own sales tax. Ask the accountant how to file it.`}>
      <div data-gift-cards>
        <Table head={["Sold", "Used to Pay", "Voided", "Still to Be Used"]} empty="" minWidth={420} rows={[[money(b.soldCents), money(b.usedCents), money(b.voidedCents), <b key="o">{money(b.outstandingCents)}</b>]]} />
      </div>
      {twice.length > 0 && (
        <div className="mt-3" data-gift-double>
          <p className="text-sm font-semibold">Possibly counted twice ({twice.length}): a card issued in Payments and money in under {G.GIFT_SALE_CATEGORY} of the same amount on the same day. Both are in Sold above. Ask the accountant; nothing is changed here.</p>
          <Table head={["Card", "Day", "Amount", "Books Entry"]} empty="" minWidth={420} rows={twice.map((t) => [t.code, t.day, money(t.cents), String(t.entryId)])} />
        </div>
      )}
    </Card>
  );
}

/** A626: each person's share of the tips (a report only; nothing is paid). */
export async function TipSplit({ from, to }: { from: string; to: string }) {
  const r = await (await import("@/lib/books-tips")).tipSplitReport(from, to);
  if (!r) return null;
  return (
    <Card title="Tip Split" note={`From ${from} to ${to}, ${r.mode === "even" ? "split evenly among each booking's drivers and helpers" : "to each booking's delivery driver and helper"}. A report only: nothing is paid and nothing goes to payroll by itself.`}>
      <div data-tip-split>
        <Table head={["Person", "Bookings", "Tips"]} empty="No tips on bookings with a crew." minWidth={360} rows={[...r.rows.map((x) => [x.name, String(x.bookings), money(x.cents)]), ...(r.unassignedCents ? [["Nobody assigned", "—", money(r.unassignedCents)]] : []), [<b key="t">Total</b>, "", <b key="tc">{money(r.totalCents)}</b>]]} />
      </div>
    </Card>
  );
}

/** A833: contracts ending within 30 days (Overview). */
export async function ContractsEnding({ today }: { today: string }) {
  const list = await (await import("@/lib/books-vendors")).contractsEndingSoon(today);
  if (!list.length) return null;
  return (
    <Card title="Vendor Contracts Ending Soon" note="Open contracts ending within 30 days, or already past their end date.">
      <div data-contracts-ending>
        <Table head={["Vendor", "Covers", "Ends", "Renewal"]} empty="" minWidth={480} rows={list.map((c) => [c.title, c.details.covers || "—", c.endsOn ?? "—", c.details.renewal || "—"])} />
      </div>
    </Card>
  );
}

/** A833: the vendor contracts list and form. */
export async function VendorContracts() {
  const V = await import("@/lib/books-vendors");
  if (!(await V.vendorContractsOn())) return null;
  const list = await V.listContracts();
  return (
    <Card title="Vendor Contracts" note="Each supplier contract. Ending one keeps it on the list.">
      <div data-vendor-contracts>
        <Table
          head={["Vendor", "Covers", "Starts", "Ends", "Amount", "Renewal", "Status"]}
          empty="No contracts yet."
          minWidth={720}
          rows={list.map((c) => [c.title, c.details.covers || "—", c.startsOn ?? "—", c.endsOn ?? "—", c.amountCents === null ? "—" : money(c.amountCents), c.details.renewal || "—", c.status === "ended" ? "Ended" : <form key="e" action={A.endVendorContractAction}><input type="hidden" name="id" value={c.id} /><ConfirmSubmit message="Mark this contract ended? It stays on the list." className={BTN}>End</ConfirmSubmit></form>])}
        />
      </div>
      <form action={A.addVendorContractAction} className="mt-3 flex flex-wrap items-end gap-2" data-vendor-contract-form>
        <input name="vendor" placeholder="Vendor" aria-label="Vendor" className="input w-40" />
        <input name="covers" placeholder="What it covers" aria-label="What it covers" className="input w-48" />
        <input name="startsOn" type="date" aria-label="Starts" className="input w-36" />
        <input name="endsOn" type="date" aria-label="Ends" className="input w-36" />
        <input name="amount" placeholder="Amount" aria-label="Amount" className="input w-28" />
        <input name="renewal" placeholder="Renewal" aria-label="Renewal" className="input w-32" />
        <input name="notes" placeholder="Notes" aria-label="Notes" className="input w-48" />
        <Save />
      </form>
    </Card>
  );
}

/** A835: vendor email templates; Fill In opens the filled template as a mail link (nothing is sent from here). */
export async function VendorTemplates({ use, vendor, to, today }: { use?: string; vendor?: string; to?: string; today: string }) {
  const V = await import("@/lib/books-vendors");
  if (!(await V.vendorEmailsOn())) return null;
  const list = await V.listTemplates();
  const chosen = list.find((t) => String(t.id) === use);
  const { word } = await import("@/lib/customer-words");
  const filled = chosen && vendor ? V.fillTemplate(chosen.details as { subject: string; body: string }, { vendor: vendor.slice(0, 100), date: today, business: word("invoice.businessName"), to }) : null;
  return (
    <Card title="Vendor Email Templates" note="Your own email words for suppliers. {vendor}, {date} and {business} fill in by themselves. Open in Email starts the email in your own email program; nothing is sent from here.">
      <div data-vendor-templates>
        <Table head={["Name", "Subject", "Retire"]} empty="No templates yet." minWidth={480} rows={list.map((t) => [t.title, t.details.subject, <form key="r" action={A.retireVendorTemplateAction}><input type="hidden" name="id" value={t.id} /><ConfirmSubmit message="Retire this template?" className={BTN}>Retire</ConfirmSubmit></form>])} />
      </div>
      <form action={A.saveVendorTemplateAction} className="mt-3 space-y-2" data-vendor-template-form>
        <div className="flex flex-wrap gap-2">
          <input name="name" placeholder="Name, like Order" aria-label="Template name" className="input w-40" />
          <input name="subject" placeholder="Subject" aria-label="Subject" className="input w-72" />
        </div>
        <textarea name="body" rows={4} placeholder="The email's words" aria-label="Email words" className="input w-full" />
        <Save />
      </form>
      {list.length > 0 && (
        <form method="get" action="/admin/bookkeeping" className="mt-3 flex flex-wrap items-end gap-2" data-vendor-template-fill>
          <input type="hidden" name="tab" value="settings" />
          <select name="vtpl" defaultValue={use ?? ""} aria-label="Template" className="input w-40">{list.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select>
          <input name="vname" defaultValue={vendor ?? ""} placeholder="Vendor name" aria-label="Vendor name" className="input w-40" />
          <input name="vto" defaultValue={to ?? ""} placeholder="Vendor email" aria-label="Vendor email" className="input w-48" />
          <button className="btn-dark">Fill In</button>
        </form>
      )}
      {filled && (
        <div className="mt-3 rounded border border-line p-3 text-sm" data-vendor-template-filled>
          <div className="font-bold">{filled.subject}</div>
          <pre className="whitespace-pre-wrap font-sans">{filled.body}</pre>
          <a className="mt-2 inline-block font-bold text-navy underline" href={filled.mailto}>Open in Email</a>
        </div>
      )}
    </Card>
  );
}

/** A236: the inventory download (Books Options "Inventory Download"). */
export async function InventoryDownload() {
  if ((await (await import("@/lib/books-options")).booksOptionNow("booksRptInventory")) !== "on") return null;
  const q = (f: string) => `/api/admin/books/export?report=inventory&format=${f}`;
  return (
    <Card title="Inventory" note="Every item with its category, units owned, price, size and a link to its image.">
      <div className="flex gap-3 text-sm" data-plan-downloads="inventory">
        <a className="font-bold text-navy underline" href={q("xlsx")}>Excel</a>
        <a className="font-bold text-navy underline" href={q("csv")}>CSV</a>
      </div>
    </Card>
  );
}

/** A425: all open quotes with their good-until dates in one list (while quotes expire on their date). */
export async function QuotesExpiring({ today }: { today: string }) {
  const list = await (await import("@/lib/books-documents")).quotesExpiring(today);
  if (!list) return null;
  return (
    <Card title="Quotes and When They Expire" note="Every sent quote not yet accepted, soonest first.">
      <div data-quotes-expiring>
        <Table head={["Quote", "Customer", "Good Until", "Amount"]} empty="No open quotes." minWidth={480} rows={list.map((q) => [q.number ?? `Quote ${q.id}`, q.customer, q.expired ? <b key="e" className="text-[#C83A2F]">{q.goodUntil} (expired)</b> : q.goodUntil, money(q.cents)])} />
      </div>
    </Card>
  );
}

/* Register proof pass (Dec 3, 2026): A620, A622, A623, A633. Hours and reports only: nothing is paid, nothing goes to payroll. */
const nyTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—");
const hm = (min: number) => `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`;

/** A620: the time clock (Settings), with this week's shifts; the Owner fixes a shift with a reason. */
export async function TimeClock({ from, to }: { from: string; to: string }) {
  const P = await import("@/lib/books-staff-pay");
  if (!(await P.timeClockOn())) return null;
  const { db, schema } = await import("@/lib/db");
  const { eq } = await import("drizzle-orm");
  const staff = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers).where(eq(schema.adminUsers.active, true));
  const list = await P.shifts(from, to);
  const me = await (await import("@/lib/auth")).currentStaff();
  const stale = await P.staleOpenShifts(new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }));
  return (
    <Card title="Time Clock" note={`Staff hours, ${from} to ${to}. A record only: hours never become payroll by themselves and nobody is paid from here. Only the Owner fixes a shift, with a reason; every change is in the Activity log.`}>
      <div data-time-clock className="space-y-3">
        {stale.length > 0 && (
          <p className="rounded bg-coral/10 p-2 text-sm" data-stale-shifts role="alert">
            Still clocked in from an earlier day: {stale.map((x) => `${x.name} (${x.day})`).join(", ")}. The Owner fixes the clock out time below, with a reason.
          </p>
        )}
        <form action={A.clockAction} className="flex flex-wrap items-center gap-2">
          <select name="staffId" className="rounded border px-2 py-1 text-sm" aria-label="Staff Member">
            {staff.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <button name="what" value="in" className="rounded border px-3 py-1 text-sm">Clock In</button>
          <button name="what" value="breakStart" className="rounded border px-3 py-1 text-sm">Start Break</button>
          <button name="what" value="breakEnd" className="rounded border px-3 py-1 text-sm">End Break</button>
          <button name="what" value="out" className="rounded border px-3 py-1 text-sm">Clock Out</button>
        </form>
        <Table head={["Staff Member", "Clock In", "Clock Out", "Breaks", "Worked"]} empty="No shifts in these dates." minWidth={560} rows={list.map((x) => [x.name, nyTime(x.clockIn), x.open ? "Still in" : nyTime(x.clockOut), String(x.breaks.length), hm(x.minutes)])} />
        {me?.role === "owner" && list.length > 0 && (
          <form action={A.fixShiftAction} className="flex flex-wrap items-end gap-2 text-sm">
            <label>
              Shift
              <select name="id" className="ml-1 rounded border px-2 py-1">
                {list.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}, {nyTime(x.clockIn)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Clock In
              <input type="datetime-local" name="clockIn" required className="ml-1 rounded border px-2 py-1" />
            </label>
            <label>
              Clock Out
              <input type="datetime-local" name="clockOut" required className="ml-1 rounded border px-2 py-1" />
            </label>
            <label>
              Reason
              <input name="reason" required maxLength={200} className="ml-1 rounded border px-2 py-1" />
            </label>
            <Save label="Fix Shift" />
          </form>
        )}
      </div>
    </Card>
  );
}

/** A622, A623, A633: the Owner's staff money reports (Reports tab). */
export async function StaffPayReports({ from, to }: { from: string; to: string }) {
  const me = await (await import("@/lib/auth")).currentStaff();
  if (me?.role !== "owner") return null;
  const P = await import("@/lib/books-staff-pay");
  const [c, s, k] = await Promise.all([P.commissionsReport(from, to, true), P.contractorSplitReport(from, to, true), P.staffCostPerItem(from, to, true)]);
  if (!c && !s && !k) return null;
  return (
    <Card title="Staff Money Reports" note={`From ${from} to ${to}, for the Owner only. Reports only: nothing is paid and nothing goes to payroll by itself.`}>
      <div data-staff-pay-reports className="space-y-3">
        {c && <Table head={["Commissions", "Rate", "Bookings", "Sales", "Commission"]} empty="" minWidth={480} rows={c.map((r) => [r.person, `${r.percent}%`, String(r.bookings), money(r.salesCents), money(r.commissionCents)])} />}
        {s && <Table head={["Contractor Split", "Person", "Rate", "Rentals", "Rental Amount", "Share"]} empty="" minWidth={560} rows={s.map((r) => [r.item, r.person, `${r.percent}%`, String(r.rentals), money(r.rentalCents), money(r.shareCents)])} />}
        {k && <Table head={["Staff Cost per Item", "Cost"]} empty="No clocked hours on days with bookings." minWidth={360} rows={[...k.rows.map((r) => [r.item, money(r.costCents)]), ...(k.unsharedCents ? [["Days with no bookings", money(k.unsharedCents)]] : []), [<b key="t">Total</b>, <b key="tc">{money(k.totalCents)}</b>]]} />}
      </div>
    </Card>
  );
}

/** A776, A779, A781: the accountant's downloads for the dates shown (each only while its Books Option is on). */
export async function AccountingExtrasDownloads({ from, to }: { from: string; to: string }) {
  const { booksOptionNow } = await import("@/lib/books-options");
  const list = [
    (await booksOptionNow("booksIncomeByCategory")).trim() && { report: "income-accounts", label: "Income by Account" },
    (await booksOptionNow("booksPoExport")) === "on" && { report: "purchase-orders", label: "Purchase Orders" },
    (await booksOptionNow("booksTaxOverrideFlag")) === "on" && { report: "tax-overrides", label: "Tax Overrides" },
    (await booksOptionNow("booksRptFulfillment")) === "on" && { report: "fulfillment", label: "Fulfillment" },
    !!(await booksOptionNow("booksRptVendors")).trim() && { report: "vendors", label: "Vendor List" },
  ].filter(Boolean) as { report: string; label: string }[];
  if (!list.length) return null;
  const q = (r: string, f: string) => `/api/admin/books/export?report=${r}&from=${from}&to=${to}&format=${f}`;
  return (
    <Card title="Accounting Downloads" note={`For the accountant, ${from} to ${to}. The books and the QuickBooks files stay as they are.`}>
      <div className="space-y-1 text-sm" data-accounting-extras>
        {list.map((x) => (
          <div key={x.report} className="flex gap-3" data-plan-downloads={x.report}>
            <span className="w-44">{x.label}</span>
            <a className="font-bold text-navy underline" href={q(x.report, "xlsx")}>Excel</a>
            <a className="font-bold text-navy underline" href={q(x.report, "csv")}>CSV</a>
          </div>
        ))}
      </div>
    </Card>
  );
}
