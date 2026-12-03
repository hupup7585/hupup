import { holdUntilLabel } from "@/lib/staff-hold";
import CertificateMissing from "@/components/CertificateMissing";
import { paymentResultLabel } from "@/lib/payment-result";
import { Download } from "lucide-react";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { canEditOrder } from "@/lib/edit-order";
import { abandonedCartCount, hiddenCancelledCount, listOrders } from "@/lib/admin-queries";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { StatusBadge, STATUS_LABEL } from "@/components/StatusBadge";
import { db, schema } from "@/lib/db";
import DualDate from "@/components/DualDate";
import { orderPath } from "@/lib/order-path";
import { payState } from "@/lib/pay-label";
import { word } from "@/lib/customer-words";
import { getSettings } from "@/lib/settings";
import { adminOrderNumber } from "@/lib/order-number";
import { shownStatuses } from "@/lib/status-lists";
import { ALWAYS_ON, ORDERS_CSV_COLUMNS, csvColumnsOff } from "@/lib/orders-csv";
import { saveCsvColumnsAction } from "./csv-actions";
import { mutzeTimeLabel, staffDeliveryDay } from "@/lib/mutze-night";

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; from?: string; to?: string; csvSaved?: string; placedBy?: string; cancelled?: string; archived?: string }>;
}) {
  await (await import("@/lib/customer-words")).loadWords(); // the status names in the Owner's words (Settings > Wording)
  const staff = await requireAdmin(); // Code audit M9: each page checks the sign-in itself, not only the layout
  // Abraham, Nov 29, 2026, 7:12 PM: a card sale Sola approved shows Paid here, even when Sola's notice never came
  await (await import("@/lib/sola-sweep")).sweepSoon("Orders list opened");
  await (await import("@/lib/staff-hold")).expireStaffHolds().catch(() => 0); // staff holds whose time is up show Hold expired
  const sp = await searchParams;
  const status = sp.status || "ALL";
  // New plan CR-4 (migration 0174): while orderArchiveOn is on, Show Archived lists only the archived orders (cancelled too)
  const archiveOn = await (await import("@/lib/order-archive")).orderArchiveOn();
  const showArchived = archiveOn && sp.archived === "1";
  const showCancelled = sp.cancelled === "1" || showArchived; // Q70: cancelled orders are hidden until "Show Cancelled" is ticked
  const list = await listOrders({ q: sp.q, status, from: sp.from, to: sp.to, placedBy: sp.placedBy, showCancelled, showArchived });
  // Placed By (Abraham, Nov 30, 2026, 10:49 PM ET): Website, Phone Line, the Owner and each staff member
  const { placedBy, NOT_RECORDED } = await import("@/lib/placed-by");
  const { OWNER_FULL_NAME } = await import("@/lib/config");
  const staffList = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name, role: schema.adminUsers.role }).from(schema.adminUsers).orderBy(schema.adminUsers.name);
  // Admin bugs 2 and 12 (Nov 24, 2026): the count, and how many abandoned phone carts "All" leaves out
  const hidden = status === "ALL" && !sp.q ? await abandonedCartCount({ from: sp.from, to: sp.to }) : 0;
  const hiddenCancelled = status === "ALL" && !sp.q && !showCancelled ? await hiddenCancelledCount({ from: sp.from, to: sp.to }) : 0;
  const csv = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== "csvSaved") as [string, string][]).toString();
  const editSt = (await getSettings()) as unknown as Record<string, unknown>; // the Owner's switch for Delivered orders
  const editR = await (await import("@/lib/edit-order")).editRights(staff, editSt); // deep check A-01: the person's ticks
  const csvOff = staff.role === "owner" ? csvColumnsOff((await getSettings()).ordersCsvColumnsOff) : null;
  const cap = (await import("@/lib/pay-label")).payStateOpts((await getSettings()) as unknown as Record<string, unknown>, staff.role); // Card statuses and PA-13: Admin settings, as today by default
  const dueLineOn = (await (await import("@/lib/books-options")).booksOptionNow("booksOrderListDue")) === "on"; // A765 (Books Options, Off to start)
  const mutzeCutoff = (await getSettings()).mutzeNightCutoff; // Mutze Shabbos after midnight (Dec 1, 2026)
  const { exportButtons } = await import("@/lib/export-buttons");
  const excelOn = exportButtons((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).excel;
  return (
    <div className="w-full">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-black sm:text-3xl">All Orders</h1>
        <div className="flex flex-wrap gap-2">
          <a className="btn-ghost" href={`/api/admin/orders.csv?${csv}`}><Download className="inline-block h-4 w-4 align-[-0.15em]" strokeWidth={2} aria-hidden /> Download CSV</a>
          {/* WB-38: an Excel button too, when the Owner turns it on (off = today) */}
          {excelOn && <a className="btn-ghost" href={`/api/admin/orders.csv?${csv}${csv ? "&" : ""}format=xlsx`} data-orders-xlsx><Download className="inline-block h-4 w-4 align-[-0.15em]" strokeWidth={2} aria-hidden /> Download Excel</a>}
          <Link className="btn" href="/admin/pos">+ New Booking</Link>
        </div>
      </div>
      {csvOff && (
        /* Settings plan step 4 (Owner only): a tick per CSV column; an unticked column is left out of Download CSV */
        <details className="card mb-5 p-4" data-csv-columns open={sp.csvSaved === "1" || undefined}>
          <summary className="cursor-pointer font-bold">CSV Columns{csvOff.size ? ` (${csvOff.size} Switched Off)` : ""}</summary>
          <p className="mt-1 text-sm text-muted">Tick the columns you want in Download CSV. An unticked column is left out. The Order column always stays, so each row can be matched to its order.{sp.csvSaved === "1" && <b className="ml-1 text-navy" data-csv-saved>Saved.</b>}</p>
          <form action={saveCsvColumnsAction} className="mt-3">
            <div className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
              {ORDERS_CSV_COLUMNS.map((c) => (
                <label key={c} className="flex items-center gap-2">
                  <input type="checkbox" name="col" value={c} defaultChecked={!csvOff.has(c)} disabled={c === ALWAYS_ON} data-csv-col={c} />
                  {c}
                </label>
              ))}
            </div>
            <button className="btn mt-3" type="submit">Save CSV Columns</button>
          </form>
        </details>
      )}
      <form className="card mb-5 grid gap-3 p-4 sm:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]">
        <input name="q" defaultValue={sp.q} placeholder="Name, phone, address or order number" className="input" />
        <select aria-label="Status" name="status" defaultValue={sp.status || "ALL"} className="input">
          <option value="ALL">All (Except Cancelled and Abandoned Carts)</option>
          <option value="OPEN">Open (Unpaid, Confirmed, Out)</option>
          {/* item 44: in the Owner's order (Settings > Statuses) */}
          {/* a turned-off status chosen by an older link stays in the list, so the filter shows what is really chosen */}
          {[...new Set([...shownStatuses("order", (await getSettings()) as unknown as Record<string, unknown>), ...(sp.status && sp.status in STATUS_LABEL ? [sp.status] : [])])].map((s) => (
            <option key={s} value={s}>{STATUS_LABEL[s as keyof typeof STATUS_LABEL]}</option>
          ))}
          {/* Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET), in the Owner's words */}
          {(["CARD_APPROVED", "CARD_DECLINED", "ORDER_CONFIRMED"] as const).map((s) => (
            <option key={s} value={s} data-card-filter={s}>{word(`status.${s}`)}</option>
          ))}
        </select>
        <select name="placedBy" defaultValue={sp.placedBy || ""} className="input" aria-label="Placed By" data-placed-by-filter>
          <option value="">Anyone</option>
          <option value="web">Website</option>
          <option value="phone">Phone Line</option>
          <option value="owner">{OWNER_FULL_NAME} (Owner)</option>
          {staffList.map((u) => (
            <option key={u.id} value={`staff:${u.id}`}>{u.name} ({u.role === "owner" ? "Owner" : u.role === "secretary" ? "Secretary" : "Delivery"})</option>
          ))}
          <option value="none">{NOT_RECORDED}</option>
        </select>
        <input type="date" name="from" defaultValue={sp.from} className="input" aria-label="From event date" />
        <input type="date" name="to" defaultValue={sp.to} className="input" aria-label="To event date" />
        <button className="btn-dark">Filter</button>
        <label className="flex items-center gap-2 text-sm sm:col-span-6" data-show-cancelled>
          <input type="checkbox" name="cancelled" value="1" defaultChecked={sp.cancelled === "1"} /> Show Cancelled
        </label>
        {archiveOn && (
          <label className="flex items-center gap-2 text-sm sm:col-span-6" data-show-archived>
            <input type="checkbox" name="archived" value="1" defaultChecked={showArchived} /> Show Archived
          </label>
        )}
      </form>
      <p className="mb-2 text-sm text-muted" data-order-count>
        <b className="text-navy">{list.length}</b> {list.length === 1 ? "order" : "orders"}
        {hiddenCancelled > 0 && <span data-hidden-cancelled> · {hiddenCancelled} cancelled {hiddenCancelled === 1 ? "order" : "orders"} not shown (tick Show Cancelled to see them)</span>}
        {hidden > 0 && <> · {hidden} abandoned phone {hidden === 1 ? "cart" : "carts"} not shown (cancelled before a customer was given; choose Cancelled to see them)</>}
      </p>
      <div className="card overflow-x-auto p-4">
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr>
              {/* the column names in the Owner's words (Settings > Wording, Orders list column names) */}
              {["number", "customer", "dates", "items", "channel", "placedBy", "total", "paid", "status"].map((c) => <th key={c} className="th" data-orders-col={c}>{word(`orderscols.${c}`)}</th>)}
              <th className="th"><span className="sr-only">Edit Order</span></th>
            </tr>
          </thead>
          <tbody>
            {list.map((o) => (
              <tr key={o.id} className="hover:bg-bg">
                <td className="td font-bold"><Link className="text-navy underline-offset-2 hover:underline" href={orderPath(o.id)}>{adminOrderNumber(o.id, editSt)}</Link></td>
                <td className="td">
                  {o.customer_name ?? <span className="text-muted">Caller in progress</span>}
                  <div className="text-xs text-muted">{formatPhone(o.customer_phone)}</div>
                  {o.unit_not_verified && <div data-unit-not-verified className="mt-1 inline-block rounded bg-sun px-1.5 text-xs font-bold text-navy">Unit not verified</div>}
                </td>
                {/* Mutze Shabbos after midnight (Abraham, Dec 1, 2026, 4:54 PM ET): under the Saturday, with "Mutze Shabbos, 12:15 AM" */}
                <td className="td whitespace-nowrap">
                  <DualDate yi iso={staffDeliveryDay(o.event_date, o.delivery_time, mutzeCutoff)} style="short" />
                  {mutzeTimeLabel(o.event_date, o.delivery_time, mutzeCutoff) && <div className="text-xs font-semibold text-navy" data-mutze-time>{mutzeTimeLabel(o.event_date, o.delivery_time, mutzeCutoff)}</div>}
                  <div className="text-xs text-muted">→ <DualDate yi iso={o.pickup_date} style="short" /></div>
                </td>
                <td className="td">{o.items}</td>
                <td className="td">{o.channel === "PHONE" ? "Phone" : o.channel === "WEB" ? "Website" : "In person"}</td>
                <td className="td text-xs" data-placed-by-cell>{placedBy({ channel: o.channel, createdByRole: o.created_by_role ?? null, createdByName: o.created_by_name ?? null, createdByStaffId: o.created_by_staff_id ?? null }, o.caller_phone ?? null)}</td>
                <td className="td font-bold">{formatMoney(o.total_cents ?? o.subtotal_cents)}</td>
                <td className={`td ${o.paid_cents >= (o.total_cents ?? o.subtotal_cents) && o.subtotal_cents > 0 ? "text-mint font-bold" : "text-muted"}`}>
                  {payState({ totalCents: o.total_cents, subtotalCents: o.subtotal_cents, paidCents: o.paid_cents, paymentResult: o.payment_result }, cap).state}
                  {dueLineOn && !["CANCELLED", "HOLD", "HOLD_EXPIRED"].includes(o.status) && (o.total_cents ?? o.subtotal_cents) - (o.paid_cents - (o.refunded_cents ?? 0)) > 0 && (
                    <div data-amount-due className="text-xs font-bold text-navy">Due {formatMoney((o.total_cents ?? o.subtotal_cents) - (o.paid_cents - (o.refunded_cents ?? 0)))}</div>
                  )}
                  {o.refunded_cents > 0 && (
                    <div data-refund-status className="text-xs font-bold text-coral-dark">{o.refunded_cents >= o.paid_cents ? "Refunded" : "Partly refunded"} {formatMoney(o.refunded_cents)}</div>
                  )}
                  {o.payment_result && (
                    <div data-payment-result className={`text-xs ${o.payment_result === "declined" ? "font-bold text-coral-dark" : "text-muted"}`}>
                      {paymentResultLabel({ paymentResult: o.payment_result, paymentResultAt: o.payment_result_at, cardLast4: o.card_last4, paidCents: Number(o.paid_cents ?? 0), totalCents: o.total_cents == null ? null : Number(o.total_cents) })}
                    </div>
                  )}
                </td>
                <td className="td">
                  <StatusBadge status={o.status} paidCents={o.paid_cents} paymentResult={o.payment_result} solaRefNum={o.sola_ref_num} /><CertificateMissing o={{ taxExempt: (o as { tax_exempt?: boolean }).tax_exempt, exemptFileId: (o as { exempt_file_id?: number | null }).exempt_file_id }} />
                  {o.hold_expires_at && o.status === "ON_HOLD" && (
                    <div data-staff-hold-end className="mt-1 text-xs font-semibold text-navy">{holdUntilLabel(new Date(o.hold_expires_at))}</div>
                  )}
                  {o.hold_expires_at && (o.status === "HOLD" || o.status === "PENDING_PAYMENT") && (
                    <div data-hold-end className="mt-1 text-xs font-semibold text-navy">
                      Hold ends {new Date(o.hold_expires_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })}
                    </div>
                  )}
                </td>
                {/* Message 82 item 1 (Abraham, START EDIT ORDER, Dec 2, 2026): Edit Order on every row it is allowed on */}
                <td className="td whitespace-nowrap">
                  {canEditOrder(staff.role, o.status, editSt, editR) && <Link className="btn-ghost px-3 py-1 text-xs" href={`/admin/pos?edit=${o.id}`} data-orders-edit>Edit Order</Link>}
                </td>
              </tr>
            ))}
            {list.length === 0 && (
              <tr><td colSpan={10} className="py-10 text-center text-muted">No orders match.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
