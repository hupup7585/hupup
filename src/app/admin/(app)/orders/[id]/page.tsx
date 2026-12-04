import { paymentResultLabel } from "@/lib/payment-result";
import OrderExtrasBox from "./OrderExtrasBox";
import OrderMoreBox from "./OrderMoreBox";
import CertificateMissing from "@/components/CertificateMissing";
import { itemDisplayName } from "@/lib/item-name";
import { extraLineLabel, secondDayItemLines } from "@/lib/second-day";
import { getSettings } from "@/lib/settings";
import HoldPanel from "./HoldPanel";
import ConfirmSubmit from "@/components/ConfirmSubmit";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrderWithItems, orderNumber } from "@/lib/orders";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { StatusBadge } from "@/components/StatusBadge";
import OrderActions from "./OrderActions";
import OrderPaidRefresh from "@/components/staff/OrderPaidRefresh";
import TaxExemptPanel from "./TaxExemptPanel";
import HandPricePanel from "./HandPricePanel";
import TaxOverridePanel from "./TaxOverridePanel";
import DeliveryOverridePanel from "./DeliveryOverridePanel";
import DiscountPanel from "./DiscountPanel";
import DeliveryInfoPanel from "./DeliveryInfoPanel";
import ChangedTimePanel from "./ChangedTimePanel";
import CorrectPaymentPanel from "./CorrectPaymentPanel";
import ConsentPanel from "./ConsentPanel";
import PromoSignupPanel from "./PromoSignupPanel";
import { requireAdmin } from "@/lib/auth";
import { canEditOrder } from "@/lib/edit-order";
import CustomerCardEdit from "./CustomerCardEdit";
import { canEditCustomerCard, splitName } from "@/lib/customer-card-edit";
import { staffName } from "@/lib/placed-by";
import { staffPromoStep2, staffPromoVisible } from "@/lib/staff-promo";
import { staffDisclosure } from "@/lib/sms-terms-v2";
import { NO_TEXT_CONSENT, hasTransactionalConsent } from "@/lib/sms";
import DualDate from "@/components/DualDate";
import StripePanel from "./StripePanel";
import { disputesFor } from "@/lib/stripe-ops";
import { liveRefundsOn, refundStatus, refundsFor, refundsSandbox } from "@/lib/refunds";
import { balanceDueCents, REFUND_BALANCE_LABEL, refundBalanceMode } from "@/lib/balance-due";
import RefundPanel from "./RefundPanel";
import { inboxWhen } from "@/lib/inbox-format";
import { db, schema } from "@/lib/db";
import { spokenAnswersFor } from "@/lib/speech-to-text";
import { activeDrivers, overlapsFor } from "@/lib/drivers";
import { assignDriversAction } from "./driver-actions";
import { confirmAttentionAction, reviewPaidAfterCutoffAction } from "./attention-actions";
import { attentionItemsFree } from "@/lib/late-payment";
import { STATUS_LABEL, statusHistory } from "@/lib/status-history";
import { paymentSourceLabel } from "@/lib/sola-phonepay";
import { filesForOrder } from "@/lib/message-files";
import MessageFiles from "@/components/staff/MessageFiles";
import { orderIdFromParam } from "@/lib/order-path";
import { payState } from "@/lib/pay-label";
import ServicesPanel from "./ServicesPanel";
import { SERVICE_FIELD_EXPLANATIONS } from "@/lib/order-services";

export default async function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<{ lt?: string; lts?: string; dup?: string; dups?: string; drivers?: string; driverss?: string; invoice?: string; invoices?: string; reminder?: string; reminders?: string; contract?: string; contracts?: string; plan?: string; plans?: string; call?: string; m?: string; ms?: string; ro?: string; ros?: string }> }) {
  await (await import("@/lib/customer-words")).loadWords(); // the status names in the Owner's words (Settings > Wording)
  const { id } = await params;
  const staff = await requireAdmin();
  await (await import("@/lib/staff-hold")).expireStaffHolds().catch(() => 0); // a staff hold whose time is up shows Hold expired
  let full = await getOrderWithItems(orderIdFromParam(id)); // the order number (1031) or an older id link (31)
  if (!full) notFound();
  // Order 1094 (Nov 29, 2026): an order with a payment link or Charge card now waiting is checked in Sola's own report
  // when it is opened; an approved sale that has not reached the order yet is recorded (src/lib/sola-confirm.ts)
  if (await (await import("@/lib/sola-confirm")).worthSolaCheck(full.order)) {
    const r = await (await import("@/lib/sola-confirm")).confirmFromSolaQuick(full.order.id, "order opened in Admin").catch(() => null);
    if (r?.result === "recorded") full = (await getOrderWithItems(full.order.id)) ?? full;
    // Order 1098 (Nov 30, 2026): a check that could not read Sola was silent; it is written to the logs now (the
    // 5-minute Sola watch tries again, src/lib/sola-watch.ts)
    if (!r || r.result === "unavailable") console.warn(`[sola check] order ${orderNumber(full.order.id)} opened: Sola could not be checked (${r && "error" in r ? r.error : "error"})`);
  }
  const { order: o, items, customer, services: allServices } = full;
  // New plan WF-4.2-8: opened from a call with the Owner's switch on, nothing private shows until the identity is confirmed
  {
    const idc = await import("@/lib/identity-check");
    const gate = await idc.identityGate((await getSettings()) as unknown as Record<string, unknown>, o.id, ((await searchParams) ?? {}).call);
    if (gate) {
      const match = await idc.callerMatchesCustomer(gate.call, customer?.phone);
      const { confirmIdentityAction } = await import("./identity-actions");
      return (
        <div className="w-full">
          <Link href="/admin/calls" className="text-sm font-bold text-navy underline-offset-2 hover:underline">← Calls</Link>
          <div className="card mt-3 max-w-xl p-5" data-identity-gate>
            <h1 className="text-2xl font-black">Order Number {orderNumber(o.id)}: Confirm Who Is Calling</h1>
            <p className="mt-2 text-sm">This order was opened from a call. Ask the caller to confirm the order (for example the event date and the address) before anything private is shown.</p>
            <p className="mt-2 text-sm font-semibold" data-identity-match={match === null ? "unknown" : match ? "yes" : "no"}>
              {match === null ? "The caller's number could not be compared with the customer's phone." : match ? "The caller's number is the customer's phone." : "The caller's number is not the customer's phone."}
            </p>
            <form action={confirmIdentityAction} className="mt-4">
              <input type="hidden" name="orderId" value={o.id} />
              <input type="hidden" name="call" value={gate.call} />
              <button className="btn">Identity Confirmed This Call</button>
            </form>
          </div>
        </div>
      );
    }
  }
  // Order discounts (Abraham, Dec 2, 2026): kept as their own lines; the Services box lists only the charges
  const services = allServices.filter((s) => s.amountCents >= 0);
  const discountLines = allServices.filter((s) => s.amountCents < 0);
  const chargesCents = services.reduce((n, s) => n + s.amountCents, 0);
  const discountCents = -discountLines.reduce((n, s) => n + s.amountCents, 0);
  const due = balanceDueCents(o); // decision 88: a refund added back to the balance is owed again
  const textStatus = !customer?.phone ? "none" : customer.smsOptOut ? "stopped" : (await hasTransactionalConsent(customer.phone)) ? "ok" : "none";
  return (
    <div className="w-full">
      <Link href="/admin/orders" className="text-sm font-bold text-navy underline-offset-2 hover:underline">← All Orders</Link>
      <div className="mb-5 mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-black sm:text-3xl">Order Number {(await import("@/lib/order-number")).adminOrderNumber(o.id, (await getSettings()) as unknown as Record<string, unknown>)}</h1>
        <StatusBadge status={o.status} paidCents={o.paidCents} paymentResult={o.paymentResult} solaRefNum={o.solaRefNum} /><CertificateMissing o={o as never} />{await unpaidConfirmedBadge(o)}{o.status === "PENDING_PAYMENT" && <OrderPaidRefresh orderId={o.id} paidCents={o.paidCents} />}
        <span className="text-sm text-muted">{o.channel === "PHONE" ? "Booked by phone" : o.channel === "WEB" ? "Booked on the website" : "Booked in person"} · <DualDate yi at={o.createdAt} /></span>
      </div>
      {await (async () => {
        // Placed By (Abraham, Nov 30, 2026, 10:49 PM ET): Website, Phone Line (the caller's number) or the staff member
        // signed in to Admin; saved when the order was made and never edited
        const { placedBy } = await import("@/lib/placed-by");
        const { eq: eqC } = await import("drizzle-orm");
        const [call] = o.channel === "PHONE" && o.callSid ? await db.select({ from: schema.callSessions.fromNumber }).from(schema.callSessions).where(eqC(schema.callSessions.callSid, o.callSid)).limit(1) : [];
        return <p className="-mt-3 mb-5 text-sm" data-placed-by><b>Placed By:</b> {placedBy(o, o.channel === "PHONE" ? call?.from ?? o.textPhone ?? customer?.phone ?? null : null)}</p>;
      })()}
      {/* Address check with two backups (Abraham, Nov 27, 2026): red while the house is not confirmed on the map */}
      {await (async () => {
        const { addressMarks } = await import("@/lib/address-checks");
        const mark = (await addressMarks([o.id])).get(o.id);
        const SOURCE: Record<string, string> = { google: "Google Maps", census: "US Census Bureau (backup 1)", openstreetmap: "OpenStreetMap (backup 2)", town: "the town name only (no map service answered)" };
        return (
          <>
            {mark && (
              <div data-address-mark className="mb-3 rounded-xl border-2 border-[#C83A2F] bg-[#FFE6E4] p-3 text-sm font-semibold text-[#5C1A14]">
                {mark}. The delivery price came from the town on the order. The address is checked again automatically; nothing is charged, refunded or cancelled by itself.
              </div>
            )}
            {o.addressSource && <p data-address-source className="mb-3 text-xs text-muted">Address placed on the map by: {SOURCE[o.addressSource] ?? o.addressSource}</p>}
          </>
        );
      })()}
      {o.status === "NEEDS_ATTENTION" && (await (async () => {
        const free = await attentionItemsFree(o.id);
        // Order 1096 (Hark, Nov 29, 2026, 8:13 PM): the box says the real reason the order needs attention. "Paid after
        // the hold ended" (and the email to the customer) only when that is what happened; a short payment, a payment on a
        // cancelled order and the rest show their own reason, never the late-payment words
        const { and: andH, desc: descH, eq: eqH } = await import("drizzle-orm");
        const [why] = await db
          .select({ reason: schema.orderStatusHistory.reason })
          .from(schema.orderStatusHistory)
          .where(andH(eqH(schema.orderStatusHistory.orderId, o.id), eqH(schema.orderStatusHistory.toStatus, "NEEDS_ATTENTION")))
          .orderBy(descH(schema.orderStatusHistory.id))
          .limit(1);
        const reason = why?.reason ?? "";
        const lateTaken = /after the hold ended; the items were taken/i.test(reason);
        // Decision 14 (Nov 30, 2026, 10:47 PM ET): paid after the Shabbes / Yom Tov cut-off: the Owner reviews it
        const P = await import("@/lib/paid-after-cutoff");
        if (P.isPaidAfterCutoff(reason))
          return (
            <div data-needs-attention data-paid-after-cutoff className="mb-5 rounded-xl border-2 border-[#C83A2F] bg-[#FFE6E4] p-4 text-sm text-[#5C1A14]">
              <span className="rounded bg-[#C83A2F] px-2 py-0.5 text-xs font-bold text-white" data-paid-after-cutoff-tag>{P.PAID_AFTER_CUTOFF_TAG}</span>
              <p className="mt-2">{P.PAID_AFTER_CUTOFF_EXPLAIN}</p>
              <p className="mt-1">Paid: ${(o.paidCents / 100).toFixed(2)}. The items stay held until the Owner confirms or cancels.</p>
              {staff.role === "owner" ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <form action={reviewPaidAfterCutoffAction.bind(null, o.id, "confirm")}>
                    <button className="btn-dark" data-paid-after-cutoff-confirm>Confirm Order</button>
                  </form>
                  <form action={reviewPaidAfterCutoffAction.bind(null, o.id, "cancel")}>
                    <button className="btn-ghost" data-paid-after-cutoff-cancel>Cancel Order (Refund in Sola)</button>
                  </form>
                </div>
              ) : (
                <p className="mt-2 text-xs">Only the Owner can confirm or cancel this order.</p>
              )}
            </div>
          );
        return (
          <div data-needs-attention className="mb-5 rounded-xl border-2 border-[#C83A2F] bg-[#FFE6E4] p-4 text-sm text-[#5C1A14]">
            {lateTaken ? (
              <>
                <b>Needs staff attention.</b> This customer paid after the hold ended, and another customer had booked the items. The customer was emailed to call customer service, extension 3.
                <div className="mt-2">{free ? "The items are free again now." : "The items are still taken on those days: offer another date or item, or a refund."}</div>
              </>
            ) : (
              <>
                <b>Needs staff attention.</b> {reason || "Check this order."}
                {balanceDueCents(o) > 0 && <div className="mt-2">Still due: ${(balanceDueCents(o) / 100).toFixed(2)}.</div>}
              </>
            )}
            {staff.role !== "delivery" && free && (
              <form action={confirmAttentionAction.bind(null, o.id)} className="mt-3">
                <button className="btn-dark">Confirm Order</button>
              </form>
            )}
          </div>
        );
      })())}
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          <div className="card p-5">
            <div className="mb-4 grid gap-4 sm:grid-cols-2">
              <div>
                <div className="label">Delivery</div>
                {/* Mutze Shabbos after midnight (Abraham, Dec 1, 2026, 4:54 PM ET): shown under the Saturday, with its time */}
                {await (async () => {
                  const { mutzeTimeLabel, staffDeliveryDay } = await import("@/lib/mutze-night");
                  const cutoff = (await (await import("@/lib/settings")).getSettings()).mutzeNightCutoff;
                  const label = mutzeTimeLabel(o.eventDate, o.deliveryTime, cutoff);
                  return (
                    <>
                      <div className="font-bold"><DualDate yi iso={staffDeliveryDay(o.eventDate, o.deliveryTime, cutoff)} /></div>
                      {label && <div className="text-sm font-semibold text-navy" data-mutze-time>{label}</div>}
                    </>
                  );
                })()}
              </div>
              <div><div className="label">Pickup</div><div className="font-bold"><DualDate yi iso={o.pickupDate} /></div></div>
            </div>
            <table className="w-full text-sm">
              <thead><tr><th className="th">Item</th><th className="th">Qty</th><th className="th">Price</th><th className="th text-right">Total</th></tr></thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id}><td className="td font-semibold"><span className="flex items-center gap-2">{i.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={i.imageUrl} alt="" className="h-10 w-10 shrink-0 rounded-md border border-line object-cover" data-order-item-photo />
                  ) : null}<span data-order-item-name>{itemDisplayName(i.categoryName, i.name)}</span></span></td><td className="td">{i.qty}</td><td className="td">{formatMoney(i.unitPriceCents)}</td><td className="td text-right">{formatMoney(i.qty * i.unitPriceCents)}</td></tr>
                ))}
                {/* Abraham, Nov 29, 2026: each item's second day, dated, after all the first-day items */}
                {secondDayItemLines(items, o)?.lines.map((l, n) => (
                  <tr key={`sd${n}`} data-second-day-item><td className="td font-semibold">{(() => { const it = items.find((i) => i.name === l.name); return it ? itemDisplayName(it.categoryName, it.name) : l.name; })()}<span className="block text-xs font-normal text-muted">{secondDayItemLines(items, o)!.label}</span></td><td className="td">{l.qty}</td><td className="td">{l.cents % l.qty === 0 ? formatMoney(l.cents / l.qty) : "—"}</td><td className="td text-right">{formatMoney(l.cents)}</td></tr>
                ))}
                {/* Order discounts (Abraham, Dec 2, 2026): each its own line */}
                {discountLines.map((d) => (
                  <tr key={`disc${d.id}`} data-discount-line><td className="td font-semibold">Discount{d.note ? `: ${d.note}` : ""}</td><td className="td">1</td><td className="td">{formatMoney(d.amountCents)}</td><td className="td text-right">{formatMoney(d.amountCents)}</td></tr>
                ))}
                {/* One and a half days (Abraham, Nov 28, 2026, 11:35 PM): the extra half day as its own line */}
                {o.offerDiscountCents < 0 && !secondDayItemLines(items, o) && (
                  <tr data-second-day><td className="td font-semibold">{extraLineLabel(o.offerNote)}</td><td className="td">1</td><td className="td">{formatMoney(-o.offerDiscountCents)}</td><td className="td text-right">{formatMoney(-o.offerDiscountCents)}</td></tr>
                )}
              </tbody>
            </table>
            <div className="mt-3 space-y-1 text-right">
              {o.totalCents !== null ? (
                <>
                  <div className="text-sm text-muted">Rentals {formatMoney(o.subtotalCents)} · Delivery {formatMoney(o.deliveryFeeCents)}{chargesCents ? ` · Services ${formatMoney(chargesCents)}` : ""}{discountCents ? ` · Discounts ${formatMoney(-discountCents)}` : ""} · Sales tax ({o.taxPercent}%) {formatMoney(o.taxCents)}</div>
                  {/* New plan WF-34: the taxable and non-taxable amounts (only while taxCategoriesOn is on; services carry their own tax) */}
                  {(await (async () => {
                    const st = (await getSettings()) as unknown as Record<string, unknown>;
                    const tc = await import("@/lib/tax-categories");
                    if (!tc.taxCategoriesOn(st)) return null;
                    const untaxed = await (await import("@/lib/orders")).orderUntaxedCents(db, o.id, o.subtotalCents);
                    const { taxedDelivery } = await import("@/lib/y-options");
                    const sp = tc.taxSplit({ subtotalCents: o.subtotalCents, deliveryFeeCents: o.deliveryFeeCents, untaxedCents: untaxed, deliveryTaxed: taxedDelivery(o.deliveryFeeCents, st) > 0 || o.deliveryFeeCents === 0, taxExempt: o.taxExempt });
                    return <div className="text-sm text-muted" data-tax-split>Taxable Amount {formatMoney(sp.taxableCents)} · Non-Taxable Amount {formatMoney(sp.nonTaxableCents)}</div>;
                  })())}
                  {o.offerNote && o.offerDiscountCents >= 0 && <div className="text-sm font-semibold text-navy" data-offer>Offer: {o.offerNote} ({o.offerDiscountCents >= 0 ? `${formatMoney(o.offerDiscountCents)} off` : `${formatMoney(-o.offerDiscountCents)} added`}, already in the rentals)</div>}
                  <div>Total <b className="ml-3 text-lg">{formatMoney(o.totalCents)}</b></div>
                </>
              ) : (
                <>
                  <div>Total <b className="ml-3 text-lg">{formatMoney(o.subtotalCents + o.servicesCents)}</b></div>
                  {o.servicesCents > 0 && <div className="text-xs text-muted">Rentals {formatMoney(o.subtotalCents)} + services {formatMoney(o.servicesCents)}; delivery and sales tax are added when the order is priced.</div>}
                  {(await (async () => {
                    // No delivery price: the reason, in words (the price is never set by hand)
                    const { pricingProblem } = await import("@/lib/order-pricing");
                    const why = await pricingProblem(o.id);
                    return why ? <div className="text-sm font-semibold text-coral-dark" data-no-delivery-price>{why}</div> : null;
                  })())}
                </>
              )}
              <div className={`text-sm ${payState(o).declined ? "font-bold text-coral-dark" : "text-muted"}`} data-pay-state>{o.paidCents > 0 ? `Paid ${formatMoney(o.paidCents)}` : payState(o, (await import("@/lib/pay-label")).payStateOpts((await getSettings()) as unknown as Record<string, unknown>, staff.role)).state}{o.paymentMethod ? ` (${paymentSourceLabel(o.paymentMethod)})` : ""}{o.solaRefNum ? ` · Sola ref ${o.solaRefNum}` : ""}</div>
              {/* Correct (Q57, Abraham, Dec 1, 2026): Owner only; fixes the recorded amount, never charges or refunds */}
              {(await (await import("@/lib/staff-perms")).can(staff, "action:correctPayment")) && <CorrectPaymentPanel orderId={o.id} paidCents={o.paidCents} />}
              {await (async () => {
                // Payments decisions Y43, Y45, Y46 (each Off to start, except Y45's own button for the Owner and Secretary)
                const alt = await import("@/lib/money-alternatives");
                const P = await import("./MoneyAltPanels");
                const s = (await getSettings()) as unknown as Record<string, unknown>;
                const canCorrect = await (await import("@/lib/staff-perms")).can(staff, "action:correctPayment");
                const pm = await import("@/lib/payment-methods");
                const methods = pm.recordOptions(pm.parseMethods(s.paymentMethodList as never), { bank: (await import("@/lib/offline-payments")).bankTransferOn(s) }).filter((m) => (alt.CHANGE_METHODS as readonly string[]).includes(m.value));
                return (
                  <>
                    {!canCorrect && alt.secretaryMayAskCorrection(s, staff.role) && <CorrectPaymentPanel orderId={o.id} paidCents={o.paidCents} ask />}
                    {staff.role === "owner" && <P.CorrectionRequests orderId={o.id} requests={await alt.pendingCorrections(o.id)} />}
                    {o.paidCents > 0 && alt.payMethodChangeAllowed(s, staff.role) && <P.ChangePaymentMethodPanel orderId={o.id} current={o.paymentMethod ?? null} methods={methods} />}
                  </>
                );
              })()}
              {o.paymentResult && (
                <div data-payment-result className={`text-sm ${o.paymentResult === "declined" ? "font-bold text-coral-dark" : "text-[#13895C] font-semibold"}`}>
                  {paymentResultLabel(o)}
                </div>
              )}
              {(await (async () => {
                // Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET): the amount Sola approved, not counted until Sola's records show it
                const { cardStatusOf } = await import("@/lib/card-status-of");
                if (cardStatusOf(o) !== "CARD_APPROVED") return null;
                const info = await (await import("@/lib/card-status")).cardApprovedInfo(o.id);
                if (!info) return null;
                const { default: SolaAutoMatchPoller } = await import("./SolaAutoMatchPoller");
                return (
                  <div className="text-sm font-semibold text-[#13895C]" data-card-approved>
                    <SolaAutoMatchPoller orderId={o.id} />
                    {`Card Approved${info.cents ? `: paid ${formatMoney(info.cents)}` : ""} (Sola ref ${info.ref}). Not in Sola's records yet: the items stay held and nothing is booked until Sola confirms it (checked every few minutes).`}
                  </div>
                );
              })())}
              {(await (async () => {
                // Hark for Abraham, Nov 30, 2026, 10:23 PM: every payment on the order, saved by itself for a card payment
                // (Ref #, way, card, time, where from), the same as one staff recorded by hand
                const pays = await (await import("@/lib/order-payments")).orderPayments(o.id);
                // Refund anytime (Nov 30, 2026, 10:50 PM): each refund in the same list, "Refunded $X.XX (way) · Sola ref ..."
                const backs = await (await import("@/lib/refund-anytime")).refundLines(o.id);
                if (!pays.length && !backs.length) return null;
                return (
                  <div className="mt-2 text-left" data-order-payments>
                    <div className="text-xs font-bold text-muted">Payments</div>
                    <ul className="text-xs">
                      {pays.map((p, n) => (
                        <li key={n} data-order-payment>
                          {inboxWhen(p.at)} · {formatMoney(p.cents)} · {p.way}{p.card ? ` (${p.card})` : ""}{p.ref ? ` · Ref # ${p.ref}` : ""} · {p.source}
                        </li>
                      ))}
                      {backs.map((b, n) => (
                        <li key={`r${n}`} className="font-semibold text-coral-dark" data-order-refund>
                          {inboxWhen(b.at)} · {b.text}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })())}
              {staff.role === "owner" && (await (async () => {
                // Website-First p5 (Dec 3, 2026, switch offlineAwaitingReview): payments recorded by hand by staff that
                // wait for the Owner's check; Mark Checked is logged with who and when (no money moves)
                const waiting = await (await import("@/lib/offline-payments")).offlineAwaitingReview(o.id);
                if (!waiting.length) return null;
                const { OfflineReviewPanel } = await import("./OfflineReviewPanel");
                return <OfflineReviewPanel orderId={o.id} rows={waiting.map((w) => ({ id: w.id, text: `${inboxWhen(w.at)} · ${formatMoney(w.cents)} · ${w.methodName ?? paymentSourceLabel(w.method)}${w.reference ? ` · Ref # ${w.reference}` : ""}${w.by ? ` · Recorded by ${w.by}` : ""}` }))} />;
              })())}
              {(await (async () => {
                // Every phone card try on this order: time and result, never card numbers (Abraham, Nov 15, 2026)
                const tries = await db.select().from(schema.phonepayAttempts).where((await import("drizzle-orm")).eq(schema.phonepayAttempts.orderId, o.id)).orderBy(schema.phonepayAttempts.startedAt);
                if (!tries.length) return null;
                const label = (r: string | null) => (r === "paid" ? "Paid" : r === "wrong_amount_voided" ? "Wrong amount, voided" : r === "wrong_amount_not_voided" ? "Wrong amount, NOT voided (check Sola)" : r === "check_failed" ? "Sola could not be checked" : r === "check_failed_seen" ? "Sola could not be checked (looked at again by the next try)" : r === "declined" ? "Did not go through" : "In progress");
                return (
                  <ul className="mt-1 text-xs text-muted" data-phone-card-tries>
                    {tries.map((t) => (
                      <li key={t.id}>
                        Phone card try {t.tryNumber}: {inboxWhen(t.startedAt)}, {label(t.result)}
                      </li>
                    ))}
                  </ul>
                );
              })())}
              {refundStatus(o) && <div className="text-sm font-bold text-coral-dark" data-refund-status>{refundStatus(o)}: {formatMoney(o.refundedCents)}</div>}
              {/* Decision (Abraham, Nov 30, 2026, 10:05 PM ET): a cancelled order shows the money kept, "Paid $X, not refunded" */}
              {o.status === "CANCELLED" && o.paidCents > o.refundedCents && (await (await import("@/lib/cancel-refund")).notRefundedLines(o.id)).map((l) => (
                <div key={l} className="text-sm font-bold text-coral-dark" data-not-refunded>{l}</div>
              ))}
              {o.stripePaymentId && <div className="text-xs text-muted">Stripe payment {o.stripePaymentId}</div>}
              {due > 0 && <div className="text-sm font-bold text-coral">Balance due {formatMoney(due)}</div>}
              {/* Add items (Abraham, Nov 30, 2026, 10:35 PM ET): the balance reaches $0: Paid in full */}
              {due <= 0 && o.paidCents > 0 && o.status !== "CANCELLED" && <div className="text-sm font-bold text-[#13895C]" data-paid-in-full>Paid in full</div>}
              {(await (async () => {
                // Each payment on its own line (Nov 30, 10:35 PM ET): amount, how, date and time, and the card reference
                // Sola or Stripe gave (saved with the payment in Bookkeeping); corrected (undone) entries are left out
                const { sql: sqlP } = await import("drizzle-orm");
                const pays = (await db.execute(sqlP`SELECT e.id, e.amount_cents, e.method, e.ref, e.check_no, e.created_at FROM book_entries e WHERE e.order_id = ${o.id} AND e.kind = 'income' AND e.source = 'auto' AND e.corrects_id IS NULL AND NOT EXISTS (SELECT 1 FROM book_entries c WHERE c.corrects_id = e.id) ORDER BY e.created_at, e.id`)).rows as { id: number; amount_cents: number; method: string | null; ref: string | null; check_no: string | null; created_at: string | Date }[];
                if (!pays.length) return null;
                return (
                  <table className="mt-2 w-full text-xs" data-payments>
                    <thead>
                      <tr><th className="th">Payment</th><th className="th">Amount</th><th className="th">How</th><th className="th">Date and Time</th><th className="th">Reference</th></tr>
                    </thead>
                    <tbody>
                      {pays.map((p, n) => (
                        <tr key={p.id} data-payment-row>
                          <td className="td">{n + 1}</td>
                          <td className="td">{formatMoney(Number(p.amount_cents))}</td>
                          <td className="td">{paymentSourceLabel(p.method)}</td>
                          <td className="td">{inboxWhen(new Date(p.created_at))}</td>
                          <td className="td">{p.ref && !/^(manual|cash|check|zelle|other)/i.test(p.ref) ? p.ref : p.check_no || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                );
              })())}
            </div>
          </div>
          {/* Custom-amount services (Abraham, Nov 26, 2026): Owner and Secretary */}
          <ServicesPanel
            orderId={o.id}
            cancelled={o.status === "CANCELLED"}
            help={SERVICE_FIELD_EXPLANATIONS}
            services={services.map((s) => ({ id: s.id, name: s.name, amountCents: s.amountCents, note: s.note, showNoteOnReceipt: s.showNoteOnReceipt, taxable: s.taxable, locked: Boolean(s.lockedAt) }))}
            catalog={await (async () => {
              // first item (+ the outside-KJ extra outside Kiryas Joel) + each additional item (Abraham, Dec 1, 2026, 3:49 / 3:53 PM ET)
              const m = await import("@/lib/setup-addon");
              const items = full.items.reduce((n, i) => n + i.qty, 0);
              const list = await (await import("@/lib/service-catalog")).listCatalog({ activeOnly: true });
              const inKj = list.some((c) => c.outsideKjExtraCents) ? await m.setupInKj(full.order.deliveryAddress ?? full.customer?.address ?? null) : true;
              const st = await (await import("@/lib/setting-options")).settingsForOrder(o.id, "admin"); // AD-01 (and the Owner's option rules for this order)
              return list.map((c) => ({ id: c.id, name: c.name, priceCents: m.setupPriceFor(m.withSetupOptions({ name: c.name, priceCents: c.priceCents, additionalCents: c.additionalPriceCents, outsideKjExtraCents: c.outsideKjExtraCents }, st as never), items, inKj), taxable: c.taxable }));
            })()}
            fees={((fl: import("@/lib/fees-tax").AddedFee[], auto: string) => [...fl.filter((f) => f.on && f.when === "manual"), ...(auto === "off" ? fl.filter((f) => f.on && f.when !== "manual") : [])])((await import("@/lib/fees-tax")).parseFees((await getSettings()).addedFees), String((await getSettings()).addedFeesAutomatic)).map((f) => ({ id: f.id, name: f.name, amountCents: f.amountCents, taxed: f.taxed })).concat(await (async () => { const w = await (await import("@/lib/rule-types/damage-waiver")).waiverOfferFor(o.id); return w ? [w] : []; })())}
            isOwner={staff.role === "owner"}
            cardLast4={o.cardLast4}
            paidCents={o.paidCents}
          />
          {/* New plan WF-10-3: a PDF copy of each terms acceptance (the Owner's switch, Off = not shown) */}
          {(await getSettings()).signedCopyPdfOn === true && (await (async () => {
            const { acceptancesFor, METHOD_WORDS } = await import("@/lib/signed-copy");
            const list = await acceptancesFor(o.id);
            const { nyStamp } = await import("@/lib/reports");
            return (
              <div className="card p-5" data-signed-copies>
                <h2 className="font-bold">Signed Terms</h2>
                {!list.length ? <p className="text-sm text-muted">No terms accepted on this order yet.</p> : (
                  <ul className="mt-1 grid gap-1 text-sm">
                    {list.map((a) => (
                      <li key={a.id}>
                        <a className="text-navy underline" href={`/api/admin/terms-copy/${a.id}`} target="_blank" rel="noopener noreferrer" data-signed-copy={a.id}>Download PDF</a>{" "}
                        · {nyStamp(a.acceptedAt)} · {METHOD_WORDS[a.method] ?? a.method} · Version {a.termsVersion}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })())}
          {/* New plan WF-10-4: the changes record (the Owner's switch, Off = not shown) */}
          {(await getSettings()).amendmentPdfOn === true && (await (async () => {
            const n = (await (await import("@/lib/signed-copy")).orderChanges(o.id)).length;
            return (
              <div className="card p-5" data-order-changes>
                <h2 className="font-bold">Changes After Booking ({n})</h2>
                {n ? <a className="text-sm text-navy underline" href={`/api/admin/order-changes/${o.id}`} target="_blank" rel="noopener noreferrer">Download PDF</a> : <p className="text-sm text-muted">No changes saved with Edit Order.</p>}
              </div>
            );
          })())}
          {/* Order discounts (Abraham, Dec 2, 2026, URGENT): Owner; Secretary only when the Owner allows it; never Delivery */}
          {await (async () => {
            const props = await (await import("@/lib/order-discounts")).discountBoxProps(o.id, staff);
            return props ? <DiscountPanel {...props} /> : null;
          })()}
          {o.paidCents > 0 && (await (await import("@/lib/refund-anytime")).canRefund(staff)) && (await (async () => {
            // REFUND ANYTIME, ANY AMOUNT (Hark for Abraham, Nov 30, 2026, 10:50 PM ET): every order with money on it, in any
            // status, any amount up to what each payment still has; Owner, and a Secretary the Owner allowed
            const { refundablePayments } = await import("@/lib/refund-anytime");
            const payments = await refundablePayments(o.id);
            const target = await (await import("@/lib/refunds")).cardRefundTarget(o);
            const [refunds, disputes] = await Promise.all([refundsFor(o.id), target?.provider === "stripe" && staff.role === "owner" ? disputesFor(o.id) : Promise.resolve([])]);
            if (!payments.length && !refunds.length) return null;
            const users = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers);
            const who = (r: { source: string; userId: number | null }) => (r.source === "stripe_dashboard" ? "Stripe dashboard" : r.userId ? (users.find((u) => u.id === r.userId)?.name ?? "Staff") : "Owner");
            const provider = payments.find((p) => p.kind === "card")?.provider ?? target?.provider ?? "sola";
            const ready = (await liveRefundsOn()) || refundsSandbox(provider);
            const notReady =
              provider === "stripe"
                ? process.env.STRIPE_REFUNDS_KEY
                  ? "live refunds wait for your OK (sandbox key only for now)."
                  : "Stripe refunds need STRIPE_REFUNDS_KEY in Vercel (sandbox key first)."
                : process.env.SOLA_API_KEY
                  ? "live refunds wait for your OK (Sola sandbox only for now: SOLA_REFUND_MODE=sandbox)."
                  : "Sola refunds need SOLA_API_KEY in Vercel.";
            return (
              <>
                <RefundPanel
                  orderId={o.id}
                  orderNo={orderNumber(o.id)}
                  payments={payments.map((p) => ({ key: p.key, kind: p.kind, provider: p.provider, last4: p.last4, leftCents: p.leftCents, label: p.label }))}
                  status={refundStatus(o)}
                  ready={ready}
                  notReadyReason={ready ? null : notReady}
                  staysBooked={o.status !== "CANCELLED"}
                  refunds={refunds.map((r) => ({ id: r.id, when: inboxWhen(r.createdAt), amount: formatMoney(r.amountCents), by: who(r), balance: REFUND_BALANCE_LABEL[refundBalanceMode(r.balanceMode)], result: r.status === "failed" ? "Failed" : r.status === "pending" ? "Pending" : r.status === "sending" ? "Sending" : r.status === "unknown" ? (r.provider === "stripe" ? "No answer (check Stripe)" : "No answer (check Sola)") : "Refunded", refundId: r.stripeRefundId, error: r.error }))}
                />
                {disputes.length > 0 && (
                  <StripePanel
                    orderId={o.id}
                    ready={Boolean(process.env.STRIPE_DISPUTES_KEY)}
                    disputes={disputes.map((d) => ({ id: d.id, amount: formatMoney(d.amountCents), reason: (d.reason ?? "").replace(/_/g, " "), status: d.status.replace(/_/g, " "), dueBy: d.evidenceDueBy ? inboxWhen(d.evidenceDueBy) : null, sentAt: d.evidenceSentAt ? inboxWhen(d.evidenceSentAt) : null }))}
                  />
                )}
              </>
            );
          })())}
          {staff.role !== "delivery" && o.status !== "CANCELLED" && (await (async () => {
            const active = await activeDrivers();
            // Deep check 0600 M24: a driver who was since deactivated still shows as chosen (marked), so Save never drops them silently
            const missing = [o.deliveryDriverId, o.pickupDriverId].filter((id): id is number => id !== null && !active.some((d) => d.id === id));
            const gone = missing.length ? await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers).where((await import("drizzle-orm")).inArray(schema.adminUsers.id, missing)) : [];
            const drivers = [...active, ...gone.map((d) => ({ id: d.id, name: `${d.name} (no longer active)` }))];
            const sp = (await searchParams) ?? {};
            const { trustedMsg } = await import("@/lib/url-message");
            const driverMsg = trustedMsg(sp.drivers, sp.driverss);
            const warn = [...(await overlapsFor(o, "delivery")).map((w) => `Delivery driver also has: ${w}`), ...(await overlapsFor(o, "pickup")).map((w) => `Pickup driver also has: ${w}`)];
            const pick = (name: "delivery" | "pickup", current: number | null) => (
              <label className="block">
                <span className="label">{name === "delivery" ? "Delivery Driver" : "Pickup Driver"}</span>
                <select name={name} defaultValue={current ?? ""} className="input">
                  <option value="">Not Assigned</option>
                  {drivers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </label>
            );
            return (
              <form action={assignDriversAction.bind(null, o.id)} className="card p-5" data-drivers>
                <h2 className="mb-3 font-bold">Drivers</h2>
                {driverMsg && <p role="status" className={`mb-2 text-sm font-semibold ${driverMsg === "Drivers saved." ? "text-[#13895C]" : "text-coral"}`} data-drivers-msg>{driverMsg}</p>}
                {!active.length && <p className="mb-2 text-sm text-muted">No active Delivery logins yet. <a className="font-semibold underline" href="/admin/staff">Add one in Staff</a>.</p>}
                <div className="grid gap-3 sm:grid-cols-2">
                  {pick("delivery", o.deliveryDriverId)}
                  {pick("pickup", o.pickupDriverId)}
                </div>
                {/* New plan WF-8-2 / WF-8-6: vehicle and helper for each stop (the Owner's switch, Off = not shown) */}
                {(await getSettings()).vehiclesOn === true && (await (async () => {
                  const { listVehicles, crewWarnings } = await import("@/lib/vehicles");
                  const all = await listVehicles();
                  const staffList = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name, active: schema.adminUsers.active }).from(schema.adminUsers);
                  const crewWarn = [...(await crewWarnings(o.id, "delivery")), ...(await crewWarnings(o.id, "pickup"))];
                  const sel = (name: string, label: string, current: number | null, opts: { id: number; name: string; on: boolean }[]) => (
                    <label className="block">
                      <span className="label">{label}</span>
                      <select name={name} defaultValue={current ?? ""} className="input">
                        <option value="">None</option>
                        {opts.filter((x) => x.on || x.id === current).map((x) => <option key={x.id} value={x.id}>{x.name}{x.on ? "" : " (not in use)"}</option>)}
                      </select>
                    </label>
                  );
                  const vOpts = all.map((v) => ({ id: v.id, name: v.capacity ? `${v.name} (${v.capacity} items)` : v.name, on: v.active }));
                  const hOpts = staffList.map((u) => ({ id: u.id, name: u.name, on: u.active }));
                  return (
                    <div className="mt-3" data-crew>
                      <input type="hidden" name="crew" value="1" />
                      <div className="grid gap-3 sm:grid-cols-2">
                        {sel("vehicle:delivery", "Delivery Vehicle", o.deliveryVehicleId, vOpts)}
                        {sel("vehicle:pickup", "Pickup Vehicle", o.pickupVehicleId, vOpts)}
                        {sel("helper:delivery", "Delivery Helper", o.deliveryHelperId, hOpts)}
                        {sel("helper:pickup", "Pickup Helper", o.pickupHelperId, hOpts)}
                      </div>
                      {!all.length && <p className="mt-2 text-sm text-muted">No vehicles yet. <a className="font-semibold underline" href="/admin/delivery-settings#vehicles">Add Them in Delivery Settings</a>.</p>}
                      {crewWarn.length > 0 && (
                        <ul className="mt-3 rounded-lg bg-[#FFF8E1] px-3 py-2 text-sm font-semibold text-[#5C4600]" data-crew-warnings>
                          {crewWarn.map((w) => <li key={w}>{w}</li>)}
                        </ul>
                      )}
                    </div>
                  );
                })())}
                {warn.length > 0 && (
                  <ul className="mt-3 rounded-lg bg-[#FFF8E1] px-3 py-2 text-sm font-semibold text-[#5C4600]" data-driver-overlap>
                    {warn.map((w) => <li key={w}>Overlap: {w}</li>)}
                  </ul>
                )}
                <button className="btn-dark mt-3">Save Drivers</button>
              </form>
            );
          })())}
          {await (async () => {
            const spoken = await spokenAnswersFor(o.callSid);
            if (!spoken.length) return null;
            const fieldName: Record<string, string> = { name: "Name", address: "Address", email: "Email", catalog_local: "Catalog email (before the @)", catalog_domain: "Catalog email (after the @)" };
            return (
              <div className="card p-5" data-spoken-answers>
                <h2 className="mb-1 font-bold">Spoken Answers</h2>
                <p className="mb-3 text-xs text-muted">What the caller said, typed up by speech to text (preview test only).</p>
                <ul className="space-y-3">
                  {spoken.map((a) => (
                    <li key={a.id} className="text-sm">
                      <div><b>{fieldName[a.field] ?? a.field}:</b> {a.status === "done" ? a.text || "(nothing understood)" : a.status === "failed" ? "Could not be typed up" : "Still being typed up"}</div>
                      <audio controls preload="none" className="mt-1 w-full" src={`/api/admin/spoken/${a.id}`} />
                    </li>
                  ))}
                </ul>
              </div>
            );
          })()}
          {staff.role !== "delivery" &&
            (await (async () => {
              // Pictures and files sent or received by text for this booking (Abraham, Nov 16, 2026)
              const files = await filesForOrder(o.id);
              if (!files.length) return null;
              return (
                <div className="card p-5" data-order-text-files>
                  <h2 className="mb-1 font-bold">Files From Texts ({files.length})</h2>
                  <p className="text-xs text-muted">Sent to or received from the customer by text.</p>
                  <MessageFiles files={files} />
                </div>
              );
            })())}
          {await (async () => {
            const hist = await statusHistory(o.id);
            if (!hist.length) return null;
            return (
              <div className="card p-5" data-status-history>
                <h2 className="mb-3 font-bold">Status History</h2>
                <ol className="space-y-2 text-sm">
                  {hist.map(({ h, who }, n) => (
                    <li key={h.id}>
                      <div>
                        <b>{STATUS_LABEL[h.toStatus] ?? h.toStatus}</b>
                        {h.fromStatus ? <span className="text-muted"> (was {STATUS_LABEL[h.fromStatus] ?? h.fromStatus})</span> : null}
                      </div>
                      <div className="text-muted">
                        {/* Placed By (Nov 30, 2026): the first line names the staff member who made the order, not "System" */}
                        <DualDate at={h.at} /> · {who ?? (h.userId ? "Staff" : n === 0 && staffName(o) ? staffName(o) : "System")}
                        {h.reason ? ` · ${h.reason}` : ""}
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            );
          })()}
          {/* WF-36 Why This Price (Dec 3, 2026): each price step with its rule and amount, read only; only while priceTraceOn is on and never for a Delivery login */}
          {await (async () => {
            const pt = await import("@/lib/price-trace");
            if (!pt.priceTraceVisible(staff.role, (await getSettings()) as unknown as Record<string, unknown>)) return null;
            const steps = await pt.priceTrace(o.id).catch(() => null);
            if (!steps) return null;
            const mismatch = steps.some((s) => s.kind === "difference");
            // CR-13 (Dec 3, 2026): the totals broken down, adding up to the cent (read only)
            const tb = await (await import("@/lib/total-breakdown")).totalBreakdown(db as never, o.id).catch(() => null);
            const tbRows: [string, number][] = tb
              ? [
                  ["Subtotal", tb.subtotalCents],
                  ...tb.fees.map((f, k): [string, number] => [k === 0 && f.label === "Delivery" ? "Delivery" : `Service: ${f.label}`, f.cents]),
                  ...tb.discounts.map((d): [string, number] => [d.label === "Discount" ? "Discount" : `Discount: ${d.label}`, -d.cents]),
                  ["Taxable Subtotal", tb.taxableSubtotalCents],
                  [`Sales Tax${tb.taxPercent ? ` (${tb.taxPercent}%)` : ""}`, tb.taxCents],
                  ["Total", tb.totalCents],
                  ...(tb.depositCents !== null ? [["Deposit", tb.depositCents] as [string, number]] : []),
                  ["Paid", tb.paidCents],
                  ...(tb.refundAddedBackCents ? [["Refund Added Back", tb.refundAddedBackCents] as [string, number]] : []),
                  ["Balance", tb.balanceCents],
                  ...(tb.creditCents ? [["Credit Owed", tb.creditCents] as [string, number]] : []),
                ]
              : [];
            return (
              <details className="card p-5" data-price-trace>
                <summary className="cursor-pointer font-bold">Why This Price{mismatch ? " (Difference Found)" : ""}</summary>
                <table className="mt-3 w-full text-sm">
                  <thead><tr><th className="th">Step</th><th className="th">Rule</th><th className="th text-right">Amount</th><th className="th text-right">Running Total</th></tr></thead>
                  <tbody>
                    {steps.map((s, i) => (
                      <tr key={i} data-price-step={s.kind} className={s.kind === "difference" ? "font-bold text-coral-dark" : s.kind === "summary" ? "font-semibold" : ""}>
                        <td className="td">{s.step}</td>
                        <td className="td text-muted">{s.rule}</td>
                        <td className="td text-right">{formatMoney(s.amountCents, { cents: true })}</td>
                        <td className="td text-right">{formatMoney(s.runningCents, { cents: true })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {tbRows.length ? (
                  <table className="mt-4 w-full text-sm" data-total-breakdown>
                    <thead><tr><th className="th">Total Breakdown</th><th className="th text-right">Amount</th></tr></thead>
                    <tbody>
                      {tbRows.map(([label, cents], i) => (
                        <tr key={i} className={label === "Total" || label === "Balance" ? "font-semibold" : ""}>
                          <td className="td">{label}</td>
                          <td className="td text-right">{formatMoney(cents, { cents: true })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
              </details>
            );
          })()}
          {/* WF-12 field history (Dec 3, 2026): who changed which detail, from what to what; only while orderFieldHistoryOn is on */}
          {await (async () => {
            const fh = await import("@/lib/order-field-history");
            if (!(await fh.fieldHistoryOn())) return null;
            const rows = await fh.listOrderFieldHistory(o.id).catch(() => []);
            if (!rows.length) return null;
            const VIA: Record<string, string> = { admin: "Admin", phone: "Phone", website: "Website", system: "System" };
            const show = (v: unknown) => (v === null || v === undefined || v === "" ? "empty" : String(v));
            return (
              <details className="card p-5" data-field-history>
                <summary className="cursor-pointer font-bold">Change History ({rows.length})</summary>
                <ol className="mt-3 space-y-2 text-sm">
                  {[...rows].reverse().map((r, i) => (
                    <li key={i}>
                      <div><b>{r.label}:</b> {r.field === "total" && typeof r.from === "number" ? formatMoney(r.from) : show(r.from)} → {r.field === "total" && typeof r.to === "number" ? formatMoney(r.to) : show(r.to)}</div>
                      <div className="text-muted"><DualDate at={r.at} /> · {r.byName ?? (r.by ? "Staff" : VIA[r.via] ?? r.via)}{r.byName && r.via !== "admin" ? ` · ${VIA[r.via] ?? r.via}` : ""}</div>
                    </li>
                  ))}
                </ol>
              </details>
            );
          })()}
          {/* Box 34 (Abraham, Nov 25, 2026): the caller's recorded delivery instructions, kept with the booking */}
          {await (async () => {
            const { deliveryInstructionsFor } = await import("@/lib/voicemail");
            const msgs = await deliveryInstructionsFor(o.id, staff);
            if (!msgs.length) return null;
            return (
              <div className="card p-5" data-delivery-instructions>
                <h2 className="mb-1 font-bold">Delivery Instructions</h2>
                <p className="mb-2 text-sm text-muted">Recorded by the caller on the phone. Also in the Delivery instructions voicemail box.</p>
                <ul className="space-y-3">
                  {msgs.map((m) => (
                    <li key={m.id}>
                      <div className="text-sm text-muted">{inboxWhen(m.createdAt)} · {m.durationSec} seconds</div>
                      <audio controls preload="none" className="mt-1 w-full" src={`/api/admin/voicemail/${m.id}/audio`} />
                      {/* decision 13 part 3 (Nov 30, 2026, 10:44 PM ET): the speech-to-text words with the audio */}
                      {m.transcription?.trim() && <p className="mt-1 whitespace-pre-line text-sm" data-delivery-note-transcript><span className="font-semibold">Words: </span>{m.transcription.trim()}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })()}
          <div className="card p-5">
            <h2 className="mb-3 font-bold">Customer</h2>
            {customer ? (
              <div className="space-y-1">
                <div className="text-lg font-bold">{customer.name}</div>
                {customer.phone && <a className="block text-navy underline-offset-2 hover:underline" href={`tel:${customer.phone}`}>{formatPhone(customer.phone)}</a>}
                {customer.email && <a className="block text-navy underline-offset-2 hover:underline" href={`mailto:${customer.email}`}>{customer.email}</a>}
                {o.textPhone && o.textPhone !== customer.phone && (
                  <div data-order-text-phone className="text-sm">Texts for this order go to <b>{formatPhone(o.textPhone)}</b></div>
                )}
              </div>
            ) : (
              <p className="text-muted">Not entered yet (caller still on the phone or abandoned cart).</p>
            )}
            {/* Message 82 item 3 (Abraham, START EDIT ORDER, Dec 2, 2026): Edit on the Customer card, Owner and Secretary,
                while Awaiting payment or Confirmed (until Delivered); each save is a Status History line */}
            {canEditCustomerCard(staff.role, o.status) && (
              <CustomerCardEdit orderId={o.id} initial={{ ...splitName(customer?.name), phone: customer?.phone ? formatPhone(customer.phone) : "", email: customer?.email ?? "", address: o.deliveryAddress ?? "", instructions: o.notes ?? "" }} />
            )}
          </div>
          {customer?.phone && (
            <div data-text-consent className={`card p-4 text-sm font-semibold ${textStatus === "ok" ? "text-[#13895C]" : "text-coral"}`}>
              {textStatus === "ok" ? "Order texts: customer has given text consent." : textStatus === "stopped" ? "Customer replied STOP: no texts of any kind. They must text START and reply YES. Call or email instead." : NO_TEXT_CONSENT}
            </div>
          )}
          {customer?.phone && <ConsentPanel orderId={o.id} phoneDisplay={formatPhone(customer.phone)} disclosures={staffDisclosure()} stopped={textStatus === "stopped"} scopes={["transactional"]} />}
          {staffPromoVisible(staff.role) && (
            <PromoSignupPanel orderId={o.id} phoneDisplay={customer?.phone ? formatPhone(customer.phone) : ""} step2={customer?.phone ? staffPromoStep2(customer.phone) : "Should we text your number, or a different number?"} preview={String((await getSettings()).staffPromoMode ?? "owner_preview") !== "live"} stopped={textStatus === "stopped"} />
          )}
        </div>
        {staff.role !== "delivery" && (await (async () => {
          // Send invoice (Abraham, Nov 29, 2026, 12:19 AM): any order, any time, as often as needed; every send logged
          const { invoiceSends } = await import("@/lib/invoice-send");
          const { sendOrderInvoiceAction, sendOrderInvoiceTextAction } = await import("./invoice-send-actions");
          const textWords = await (await import("@/lib/invoice-send")).invoiceTextWords();
          const { trustedMsg } = await import("@/lib/url-message");
          const sp = (await searchParams) ?? {};
          const m = trustedMsg(sp.invoice, sp.invoices);
          const sends = await invoiceSends(o.id);
          return (
            <div>
            {/* Edit order (Abraham, Nov 30, 2026, 10:05 PM ET): opens New booking's first page filled in with this order;
                saving changes this order (same number). Owner and Secretary; not on a cancelled, delivered or picked-up order */}
            {await (async () => { const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>; return canEditOrder(staff.role, o.status, st, await (await import("@/lib/edit-order")).editRights(staff, st)); })() && (
              <div className="card mb-5 p-5" data-edit-order>
                <Link href={`/admin/pos?edit=${o.id}`} className="btn-dark block w-full text-center" data-edit-order-button>Edit Order</Link>
              </div>
            )}
            <section className="card mb-5 p-5" data-send-invoice>
              <h2 className="mb-1 font-bold">Invoice</h2>
              <p className="mb-3 text-sm text-muted">Send the customer an invoice for this order by email, any time and as often as you need (paid or not, past or future). It uses the order&rsquo;s invoice, or makes one from the order; if the order changed and nothing was paid on the old invoice, a new one replaces it. Sent during Shabbos or Yom Tov, it goes out by itself right after.</p>
              {m && <p className="mb-3 rounded-xl bg-bg p-3 text-sm font-semibold text-navy" data-send-invoice-msg>{m}</p>}
              <form action={sendOrderInvoiceAction.bind(null, o.id)}>
                <ConfirmSubmit message={`Email the invoice for this order to ${customer?.email || "the customer"}?`} className="btn-dark">Send Invoice by Email</ConfirmSubmit>
              </form>
              {textWords ? (
                <form action={sendOrderInvoiceTextAction.bind(null, o.id)} className="mt-2" data-send-invoice-text>
                  <ConfirmSubmit message={`Text the invoice link for this order to ${customer?.phone ? formatPhone(customer.phone) : "the customer"}?`} className="btn-ghost">Send Invoice by Text</ConfirmSubmit>
                </form>
              ) : (
                <p className="mt-2 text-xs text-muted">By text: waits for Abraham&rsquo;s approval of the text words (Settings, New Plan Words).</p>
              )}
              {sends.length > 0 && (
                <ul className="mt-3 grid gap-1 text-sm" data-invoice-sends>
                  {sends.map((x, n) => (
                    <li key={n}><DualDate at={x.at} /> · {x.by} · Invoice {x.number} by {x.how} to {x.to}{x.held ? ` (held until after Shabbos or Yom Tov)` : ""}</li>
                  ))}
                </ul>
              )}
            </section>
            </div>
          );
        })())}
        {(staff.role === "owner" || staff.role === "secretary") && (await (async () => {
          // WF-166 / CR-B94 rental agreement email: only while contractEmailOn is on (otherwise nothing shows, as today)
          const CE = await import("@/lib/contract-email");
          const r = CE.contractRules((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
          if (!r.on) return null;
          const { sendContractEmailAction } = await import("./contract-actions");
          const { trustedMsg } = await import("@/lib/url-message");
          const sp = (await searchParams) ?? {};
          const m = trustedMsg(sp.contract, sp.contracts);
          return (
            <section className="card mb-5 p-5" data-contract-email>
              <h2 className="mb-1 font-bold">Rental Agreement</h2>
              {m && <p className="mb-3 rounded-xl bg-bg p-3 text-sm font-semibold text-navy" data-contract-msg>{m}</p>}
              {r.ready ? (
                <form action={sendContractEmailAction.bind(null, o.id)}>
                  <ConfirmSubmit message={`Email the rental agreement link to ${customer?.email || "the customer"}?`} className="btn-dark">Send Rental Agreement</ConfirmSubmit>
                </form>
              ) : (
                <p className="text-sm" data-contract-not-ready>{CE.CONTRACT_MESSAGES.words}</p>
              )}
              <p className="mt-2 text-xs text-muted">The link opens this order&rsquo;s review-and-pay page with the rental terms. If the customer already accepted, the signed copy is attached.</p>
            </section>
          );
        })())}
        {(staff.role === "owner" || staff.role === "secretary") && (await (async () => {
          // Payment reminder emails (Complete Rental System #75-#79): only while the switch is On and the words are
          // approved (otherwise nothing shows, as today). Owner and Secretary; messages only, never a charge
          const PR = await import("@/lib/payment-reminders");
          const line = await PR.reminderLine(o);
          if (!line) return null;
          const { sendPaymentReminderAction, setPaymentRemindersOffAction } = await import("./reminder-actions");
          const { trustedMsg } = await import("@/lib/url-message");
          const { writtenDay } = await import("@/lib/deposit-rules");
          const sp = (await searchParams) ?? {};
          const m = trustedMsg(sp.reminder, sp.reminders);
          return (
            <section className="card mb-5 p-5" data-payment-reminders>
              <h2 className="mb-1 font-bold">Payment Reminders</h2>
              {m && <p className="mb-3 rounded-xl bg-bg p-3 text-sm font-semibold text-navy" data-payment-reminder-msg>{m}</p>}
              <p className="text-sm" data-payment-reminder-line>
                {line.off ? "Off for this order." : line.next.length ? `Next: ${line.next.map(writtenDay).join("; ")}.` : "No more reminders planned."}
                {" "}Sent: {line.sent.length ? line.sent.map((x) => `${writtenDay(x.day)}${x.manual ? ` (by hand${x.by ? `, ${x.by}` : ""})` : ""}${x.held ? " (held for Shabbos or Yom Tov)" : ""}`).join("; ") : "none"}.
                {" "}Most sent by the daily job: {line.max}.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <form action={sendPaymentReminderAction.bind(null, o.id)}>
                  <ConfirmSubmit message={`Email a payment reminder to ${customer?.email || "the customer"}? Nothing is charged.`} className="btn-dark">Send Payment Reminder</ConfirmSubmit>
                </form>
                <form action={setPaymentRemindersOffAction.bind(null, o.id, !line.off)}>
                  <button className="text-sm font-bold underline" data-payment-reminders-toggle>{line.off ? "Turn On Payment Reminders" : "Turn Off Payment Reminders"}</button>
                </form>
              </div>
              <p className="mt-2 text-xs text-muted">An email only: a reminder never charges a card or cancels the order.</p>
            </section>
          );
        })())}
        {staff.role === "owner" && (await (async () => {
          // Payment plans in parts (NEW PLAN Phase 1): Owner only, only while the switch is On (otherwise nothing shows,
          // as today). The plan never charges; payments recorded on the order pay the parts in date order
          const PP = await import("@/lib/payment-plan");
          const { getSettings: gs } = await import("@/lib/settings");
          if (!PP.paymentPlanOn((await gs()) as unknown as Record<string, unknown>)) return null;
          const parts = await PP.planFor(o.id);
          const problem = PP.planProblem(parts, PP.planTotal(o));
          const status = PP.partsStatus(parts, PP.planPaid(o));
          const { savePaymentPlanAction } = await import("./reminder-actions");
          const { trustedMsg } = await import("@/lib/url-message");
          const { writtenDay } = await import("@/lib/deposit-rules");
          const { formatMoney } = await import("@/lib/money");
          const sp = (await searchParams) ?? {};
          const m = trustedMsg(sp.plan, sp.plans);
          return (
            <section className="card mb-5 p-5" data-payment-plan>
              <h2 className="mb-1 font-bold">Payment Plan</h2>
              {m && <p className="mb-3 rounded-xl bg-bg p-3 text-sm font-semibold text-navy" data-payment-plan-msg>{m}</p>}
              {parts.length > 0 && (
                <ul className="mb-3 text-sm" data-payment-plan-parts>
                  {status.map((p) => (
                    <li key={p.date}>{writtenDay(p.date)}: {formatMoney(p.cents)} · {p.leftCents === 0 ? "Paid" : p.paidCents > 0 ? `${formatMoney(p.paidCents)} paid, ${formatMoney(p.leftCents)} left` : "Not paid yet"}</li>
                  ))}
                </ul>
              )}
              {problem && <p className="mb-3 text-sm font-semibold text-red-700" data-payment-plan-problem>{problem}</p>}
              <form action={savePaymentPlanAction.bind(null, o.id)}>
                <label className="block"><span className="label">Parts (One per Line: Date = Amount)</span>
                  <textarea name="plan" className="input font-mono" rows={4} defaultValue={PP.planText(parts)} placeholder="2026-12-10 = 150.00" />
                </label>
                <button className="btn-dark mt-2">Save Payment Plan</button>
              </form>
              <p className="mt-2 text-xs text-muted">The parts must add up to the order total ({formatMoney(PP.planTotal(o))}). Leave the box empty to remove the plan. A plan never charges a card. {PP.planLinkOn((await gs()) as unknown as Record<string, unknown>) ? "The payment link asks for the next part still open; the first part paid confirms the order." : "The payment link still asks for the whole balance due, not one part."}</p>
            </section>
          );
        })())}
        {staff.role !== "delivery" && (await (async () => {
          // Staff hold (Abraham, Nov 26, 2026, 11:19 PM): Admin only
          const H = await import("@/lib/staff-hold");
          const onHold = H.activeHold(o);
          const canHold = !onHold && o.paidCents === 0 && ["HOLD", "PENDING_PAYMENT", "CANCELLED", "HOLD_EXPIRED", "ON_HOLD"].includes(o.status);
          return <HoldPanel orderId={o.id} onHold={onHold} canHold={canHold} label={onHold && o.holdExpiresAt ? H.holdUntilLabel(o.holdExpiresAt) : null} explain={H.STAFF_HOLD_EXPLAIN} />;
        })())}
        {o.status !== "CANCELLED" && (await (async () => {
          // Tax exempt (Abraham, Nov 26 / Nov 29, 2026): Owner and Secretary
          const { eq: eqF } = await import("drizzle-orm");
          const [f] = o.exemptFileId ? await db.select({ name: schema.bookFiles.name }).from(schema.bookFiles).where(eqF(schema.bookFiles.id, o.exemptFileId)).limit(1) : [];
          const { canUseBooks } = await import("@/lib/books");
          const canOpen = Boolean(f) && (await canUseBooks(staff as never).catch(() => false));
          return <TaxExemptPanel orderId={o.id} taxExempt={o.taxExempt} exemptNumber={o.exemptNumber ?? ""} fileName={f?.name ?? null} fileHref={canOpen ? `/admin/bookkeeping/files/${o.exemptFileId}` : null} formSentAt={o.exemptFormSentAt?.toISOString() ?? null} taxCents={o.taxCents} />;
        })())}
        {staff.role === "owner" && (await (async () => {
          // Price by hand (new plan item 58, Dec 2, 2026): Owner only, while the switch in General Settings is on
          const HP = await import("@/lib/hand-price");
          // audit (Dec 3, 2026): an order already priced by hand keeps the box with the switch off, for Back to the Usual Price
          const on = await HP.handPriceOn();
          if (!on && o.handPriceCents === null) return null;
          const hand = o.handPriceCents === null ? null : { cents: o.handPriceCents, reason: o.handPriceReason ?? "", by: o.handPriceBy, at: o.handPriceAt ? (await import("@/lib/dual-date")).dualDateTime(o.handPriceAt) : null };
          return <HandPricePanel orderId={o.id} rentalsCents={o.subtotalCents} hand={hand} blocked={HP.handPriceBlocked(o, items.length > 0)} switchOn={on} />;
        })())}
        {staff.role === "owner" && (await (async () => {
          // New plan CR-4 (migration 0174): Archive while orderArchiveOn is on; Unarchive whenever the order is archived
          const AR = await import("@/lib/order-archive");
          const on = await AR.orderArchiveOn();
          if (!on && !o.archivedAt) return null;
          const ArchivePanel = (await import("./ArchivePanel")).default;
          const archived = o.archivedAt ? { at: (await import("@/lib/dual-date")).dualDateTime(o.archivedAt), by: o.archivedBy ?? "Owner" } : null;
          return <ArchivePanel orderId={o.id} archived={archived} canArchive={on && (AR.ARCHIVABLE_STATUSES as readonly string[]).includes(o.status)} />;
        })())}
        {staff.role === "owner" && (await (async () => {
          // Main proof 4, A328: Recalculate Totals (Owner only, while recalcTotalsOn is on; unpaid, open orders only)
          const RC = await import("@/lib/order-recalc");
          if (!RC.recalcTotalsOn((await getSettings()) as unknown as Record<string, unknown>)) return null;
          if (o.paidCents > 0 || (RC.RECALC_BLOCKED_STATUSES as readonly string[]).includes(o.status)) return null;
          const { recalcTotalsAction } = await import("./recalc-actions");
          return (
            <form id="recalc-totals" action={recalcTotalsAction} className="card mb-5 flex flex-wrap items-center gap-3 p-4" data-recalc-totals>
              <input type="hidden" name="orderId" value={o.id} />
              <button className="btn-ghost">Recalculate Totals</button>
              <span className="text-xs text-muted">Works out the prices, delivery and sales tax again from today&apos;s Catalog, offers and rules. Only while nothing is paid. Nothing is charged.</span>
            </form>
          );
        })())}
        {staff.role !== "delivery" && o.status !== "CANCELLED" && (await (async () => {
          // New plan WF-37 (Dec 3, 2026): sales tax by hand, with a reason, while taxOverrideOn is on (or one is set, to take
          // it back); the Owner, or someone with the tick "Change an Order's Sales Tax by Hand"
          const TO = await import("@/lib/tax-override");
          const on = await TO.taxOverrideOn();
          const set = await TO.getTaxOverride(o.id);
          if (!on && !set) return null;
          if (await TO.taxOverrideRefusal(staff as never, false)) return null;
          return <TaxOverridePanel orderId={o.id} taxCents={o.taxCents} set={set} switchOn={on} priced={o.totalCents !== null} />;
        })())}
        {staff.role !== "delivery" && (await (async () => {
          // New plan WF-4.4-3 (Dec 3, 2026): event details, staff only, while eventDetailsOn is on
          const ev = await import("@/lib/event-details");
          if (!ev.eventDetailsOn((await getSettings()) as unknown as Record<string, unknown>)) return null;
          const { saveEventDetailsAction } = await import("./event-details-actions");
          const { trustedMsg } = await import("@/lib/url-message");
          const sp = (await searchParams) ?? {};
          const m = trustedMsg(sp.m, sp.ms);
          const d = (o.eventDetails ?? {}) as Record<string, string>;
          const canSave = staff.role === "owner" || staff.role === "secretary";
          // New plan A306: sunset on the event day, and an empty Arrive By starts at sunset (sunsetDefaultOn, Off)
          const SD = await import("@/lib/sunset-default");
          const evSt = (await getSettings()) as unknown as Record<string, unknown>;
          const sunsetLine = SD.sunsetDefaultOn(evSt) ? SD.sunsetText(o.eventDate, evSt) : null;
          const sunsetArrive = SD.sunsetArriveBy(o.eventDate, evSt);
          return (
            <form id="event-details" action={saveEventDetailsAction} className="card mb-5 grid gap-2 p-5 sm:grid-cols-2" data-event-details>
              <h2 className="font-bold sm:col-span-2">Event Details (Staff Only)</h2>
              {m && <p className="text-sm font-semibold sm:col-span-2">{m}</p>}
              <input type="hidden" name="orderId" value={o.id} />
              {sunsetLine && <p className="text-sm text-muted sm:col-span-2" data-sunset-line>Sunset on the event day: {sunsetLine}.{!d.windowTo && sunsetArrive ? ` Arrive By starts at ${sunsetArrive}; press Save Event Details to keep it.` : ""}</p>}
              {ev.EVENT_FIELDS.map((f) => (
                <label key={f} className="block text-sm"><span className="label">{ev.EVENT_LABEL[f]}</span><input name={f} defaultValue={f === "contactPhone" && d[f] ? formatPhone(d[f]) : f === "windowTo" && !d[f] && sunsetArrive ? sunsetArrive : (d[f] ?? "")} maxLength={120} inputMode={f === "guests" ? "numeric" : f === "contactPhone" ? "tel" : undefined} disabled={!canSave || (f === "surface" && Boolean(d.surfaceKey)) /* A458: set on Edit Order */} className="input" /></label>
              ))}
              {canSave && <button className="btn-ghost sm:col-span-2 sm:w-fit">Save Event Details</button>}
            </form>
          );
        })())}
        {staff.role !== "delivery" && (await (async () => {
          // Main proof 4, A257: this order's own buffer days (before delivery, after pickup), while orderBufferDaysOn is on
          const OB = await import("@/lib/order-buffers");
          if (!OB.orderBufferDaysOn((await getSettings()) as unknown as Record<string, unknown>)) return null;
          const { saveOrderBufferDaysAction } = await import("./buffer-actions");
          const { orderBufferDays } = await import("@/lib/rental-buffer-days");
          const { trustedMsg } = await import("@/lib/url-message");
          const sp = (await searchParams) ?? {};
          const m = trustedMsg(sp.m, sp.ms);
          const cur = orderBufferDays(o.eventDetails);
          const canSave = staff.role === "owner" || staff.role === "secretary";
          return (
            <form id="buffer-days" action={saveOrderBufferDaysAction} className="card mb-5 grid gap-2 p-5 sm:grid-cols-2" data-order-buffer-days>
              <h2 className="font-bold sm:col-span-2">Buffer Days for This Order</h2>
              {m && <p className="text-sm font-semibold sm:col-span-2">{m}</p>}
              <input type="hidden" name="orderId" value={o.id} />
              <label className="block text-sm"><span className="label">Days Held Before Delivery</span><input name="before" defaultValue={cur.before || ""} inputMode="numeric" maxLength={2} disabled={!canSave} className="input" /></label>
              <label className="block text-sm"><span className="label">Days Held After Pickup</span><input name="after" defaultValue={cur.after || ""} inputMode="numeric" maxLength={2} disabled={!canSave} className="input" /></label>
              <p className="text-xs text-muted sm:col-span-2">The items stay unavailable on these days too. Refused if another booking already has them. Nothing is charged.</p>
              {canSave && <button className="btn-ghost sm:col-span-2 sm:w-fit">Save Buffer Days</button>}
            </form>
          );
        })())}
        {/* new plan (Abraham's list, Dec 3, 2026): coordinator, lost, checklist, files, team notes; each switch Off */}
        <OrderExtrasBox orderId={o.id} customerId={o.customerId ?? null} role={staff.role} st={(await getSettings()) as unknown as Record<string, unknown>} />
        {/* new plan A323 / A336 / A581 (Dec 3, 2026): attention flag, time To Be Decided, pickup sheet; each switch Off */}
        <OrderMoreBox orderId={o.id} role={staff.role} st={(await getSettings()) as unknown as Record<string, unknown>} sp={((await searchParams) ?? {}) as { om?: string; oms?: string }} />
        {/* New plan A586 (Dec 3, 2026): this order's day on the Route Planner, while routePlannerOn is on */}
        {staff.role !== "delivery" && ((await getSettings()) as unknown as Record<string, unknown>).routePlannerOn === true && o.eventDate && (
          <p className="mb-3 text-sm" data-order-route-link><a className="text-navy underline" href={`/admin/route-planner?d=${o.eventDate}`}>See the Delivery Day on the Route Planner</a>{o.pickupDate && o.pickupDate !== o.eventDate ? <> · <a className="text-navy underline" href={`/admin/route-planner?d=${o.pickupDate}`}>The Pickup Day</a></> : null}</p>
        )}
        {staff.role !== "delivery" && (await (async () => {
          // New plan A313 / A634 (salesRepsOn, Off): the sales rep who owns this order
          const SR = await import("@/lib/sales-reps");
          if (!SR.salesRepsOn((await getSettings()) as unknown as Record<string, unknown>)) return null;
          const { setSalesRepAction } = await import("../../sales-reps/actions");
          const [rep, reps] = await Promise.all([SR.repOf(o.id), SR.repChoices()]);
          const ssp = ((await searchParams) ?? {}) as { sr?: string; srs?: string };
          const srMsg = (await import("@/lib/url-message")).trustedMsg(ssp.sr, ssp.srs);
          const canSet = staff.role === "owner" || staff.role === "secretary";
          return (
            <section id="sales-rep" className="card mb-5 p-4 text-sm" data-sales-rep-box>
              <h2 className="mb-2 text-lg font-extrabold">Sales Rep</h2>
              {srMsg && <p className="mb-2 font-semibold" role="status">{srMsg}</p>}
              {canSet ? (
                <form action={setSalesRepAction} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="orderId" value={o.id} />
                  <label className="block"><span className="label">Sales Rep</span>
                    <select name="repId" defaultValue={rep ?? ""} className="input"><option value="">None</option>{reps.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
                  </label>
                  <button className="btn-ghost" type="submit">Save Sales Rep</button>
                  <a className="text-navy underline" href="/admin/sales-reps">All Sales Reps</a>
                </form>
              ) : (
                <p>{reps.find((r) => r.id === rep)?.name ?? "None"}</p>
              )}
            </section>
          );
        })())}
        {staff.role !== "delivery" && (await (async () => {
          // New plan A511 / A530 / A542 (orderEmailHistoryOn, upsellAfterBookingOn, pastCustomerPromoOn; all Off = nothing here)
          const st = (await getSettings()) as unknown as Record<string, unknown>;
          const ME = await import("@/lib/msg-extras");
          const MK = await import("@/lib/marketing-extras");
          const history = ME.orderEmailHistoryOn(st) ? await ME.orderEmailHistory(o.id) : null;
          const upsell = MK.upsellAfterBookingOn(st) ? await MK.upsellForOrder(o.id, st) : [];
          const past = await MK.pastCustomerSuggestion(o.customerId, st, o.id);
          if (!history && !upsell.length && !past) return null;
          const { dualDateTime } = await import("@/lib/dual-date");
          return (
            <section id="order-extras" className="card mb-5 p-4 text-sm" data-order-extras>
              {past && (
                <p className="mb-2" data-past-customer-suggestion><b>Suggestion:</b> this customer has {past.pastOrders} past orders, so the Owner&apos;s rule suggests {past.percent} percent off. Staff decide; to give it, use Add Discount. Nothing is applied by itself.</p>
              )}
              {upsell.length > 0 && (
                <div className="mb-2" data-upsell-suggestion>
                  <b>{MK.upsellPreviewWords(st, "afterBooking").approved ? "Add-on Offer (Not Sent):" : "Add-on Offer (Draft, Not Sent):"}</b>
                  <ul>{upsell.map((r, i) => <li key={i}>{MK.draftWords(MK.upsellPreviewWords(st, "afterBooking").words, r)}</li>)}</ul>
                </div>
              )}
              {history && (
                <div data-order-email-history>
                  <h2 className="mb-1 text-lg font-extrabold">Email History</h2>
                  {history.length === 0 ? <p className="text-muted">No emails about this order on record.</p> : (
                    <ul className="space-y-1">
                      {history.slice(0, 60).map((h, i) => (
                        <li key={i}>{dualDateTime(h.at)} · {h.source === "sent" ? `To ${h.to}: ${h.subject}` : h.source === "delivery" ? `${h.to}: ${h.subject}` : h.subject} · {h.result}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>
          );
        })())}
        {staff.role !== "delivery" && (await (async () => {
          // Repeat Orders (recurringOrdersOn, Off): each date checked like New Booking; held, never charged or sent
          const st = (await getSettings()) as unknown as Record<string, unknown>;
          if (st.recurringOrdersOn !== true && st.recurringOrdersOn !== "true") return null;
          const { repeatOrderAction } = await import("./repeat-actions");
          const rsp = ((await searchParams) ?? {}) as { ro?: string; ros?: string };
          const roMsg = (await import("@/lib/url-message")).trustedMsg(rsp.ro, rsp.ros);
          return (
            <section id="repeat-order" className="card mb-5 p-4 text-sm" data-repeat-order>
              <h2 className="mb-2 text-lg font-extrabold">Repeat This Order</h2>
              {roMsg && <p className="mb-2 font-semibold" role="status">{roMsg}</p>}
              <p className="mb-2 text-muted">Each repeat is its own order, held for the hours you choose. Shabbos, Yom Tov and closed days are skipped, and so is a late delivery on Erev Shabbos or Erev Yom Tov. Nothing is charged or sent.</p>
              <form action={repeatOrderAction} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="orderId" value={o.id} />
                <label className="block"><span className="label">Every</span><select name="every" className="input"><option value="week">Week</option><option value="month">Month</option><option value="dates">Dates I Type</option></select></label>
                <label className="block"><span className="label">Count From</span><input type="date" name="from" defaultValue={o.eventDate ?? ""} className="input" /></label>
                <label className="block w-24"><span className="label">Repeats</span><input name="count" inputMode="numeric" defaultValue="4" className="input" /></label>
                <label className="block"><span className="label">Or the Dates</span><input name="dates" placeholder="2027-06-06, 2027-06-13" className="input" /></label>
                <label className="block w-28"><span className="label">Hold Hours</span><input name="holdHours" inputMode="numeric" defaultValue="48" className="input" /></label>
                <button className="btn-ghost" type="submit">Make the Repeats</button>
              </form>
            </section>
          );
        })())}
        {staff.role !== "delivery" && (await (async () => {
          // New plan documents (Dec 3, 2026): make a document from a template for this order, its list and the download;
          // signDocsOn (Off). Nothing is sent from here: staff open the document to sign in person.
          const D = await import("@/lib/sign-docs");
          if (!D.signDocsOn((await getSettings()) as unknown as Record<string, unknown>)) return null;
          const { makeDocAction } = await import("../../documents/actions");
          const templates = await D.listTemplates();
          const docs = await D.docsForOrders([o.id]);
          const cancellable = [...new Set(templates.flatMap((t) => t.sections.filter((x) => x.cancellation).map((x) => x.title)))];
          return (
            <section id="documents" className="card mb-5 p-4 text-sm" data-order-documents>
              <h2 className="mb-2 text-lg font-extrabold">Documents</h2>
              <ul className="mb-2 space-y-1">
                {docs.map((d) => <li key={d.id}><Link className="font-semibold text-navy underline" href={`/admin/documents/${d.id}`}>{d.title}</Link> · {D.statusLabel(d)}</li>)}
                {docs.length === 0 && <li className="text-muted">No documents yet.</li>}
              </ul>
              {templates.length > 0 && (
                <form action={makeDocAction} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="orderId" value={o.id} />
                  <label className="block"><span className="label">Template</span><select name="templateId" className="input">{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
                  {staff.role === "owner" && cancellable.map((c) => <label key={c} className="flex items-center gap-1"><input type="checkbox" name="leaveOut" value={c} /> Leave Out {c}</label>)}
                  <button className="btn-ghost" type="submit">Make Document</button>
                </form>
              )}
              {docs.length > 0 && <a className="mt-2 inline-block text-navy underline" href={`/api/admin/order-docs/${o.id}`}>Download All Documents</a>}
            </section>
          );
        })())}
        {staff.role !== "delivery" && (await (async () => {
          // New plan A301 / A303 (Dec 3, 2026): make a Catalog item from a custom line (Owner), and things to bring that are
          // not charged; serviceToItemOn and pullOnlyOn (both Off). Money and the invoice are never changed here.
          const LT = await import("@/lib/order-line-tools");
          const st = (await getSettings()) as unknown as Record<string, unknown>;
          const itemOn = LT.serviceToItemOn(st) && staff.role === "owner";
          const pullOn = LT.pullOnlyOn(st);
          if (!itemOn && !pullOn) return null;
          const sp = (await searchParams) ?? {};
          const { trustedMsg } = await import("@/lib/url-message");
          const msg = trustedMsg(sp.lt, sp.lts);
          const A = await import("./line-tools-actions");
          const { eq } = await import("drizzle-orm");
          const lines = itemOn ? await db.select({ id: schema.orderServices.id, name: schema.orderServices.name, amountCents: schema.orderServices.amountCents }).from(schema.orderServices).where(eq(schema.orderServices.orderId, o.id)) : [];
          const cats = itemOn ? await db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories) : [];
          const bring = pullOn ? await LT.pullOnlyFor([o.id]) : [];
          return (
            <section id="line-tools" className="card mb-5 p-4 text-sm" data-line-tools>
              <h2 className="mb-2 text-lg font-extrabold">Line Tools</h2>
              {msg && <p className="mb-2 font-semibold">{msg}</p>}
              {pullOn && (
                <div data-pull-only>
                  <h3 className="font-bold">Things to Bring (Not Charged)</h3>
                  <p className="text-muted">Shown here and on the pull sheet only. Never on the invoice or the total.</p>
                  <ul className="my-2 space-y-1">
                    {bring.map((b) => (
                      <li key={b.id} className="flex items-center gap-2">
                        <span>{b.qty} × {b.name}</span>
                        <form action={A.removePullOnlyAction}><input type="hidden" name="orderId" value={o.id} /><input type="hidden" name="entryId" value={b.id} /><button className="text-xs text-navy underline" type="submit">Take Off</button></form>
                      </li>
                    ))}
                    {bring.length === 0 && <li className="text-muted">Nothing added yet.</li>}
                  </ul>
                  <form action={A.addPullOnlyAction} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="orderId" value={o.id} />
                    <label className="block"><span className="label">What to Bring</span><input name="name" maxLength={80} required className="input" /></label>
                    <label className="block"><span className="label">How Many</span><input name="qty" type="number" min={1} max={99} defaultValue={1} className="input w-24" /></label>
                    <button className="btn-ghost" type="submit">Add</button>
                  </form>
                </div>
              )}
              {itemOn && lines.length > 0 && (
                <form action={A.makeItemAction} className="mt-4 flex flex-wrap items-end gap-2" data-item-from-line>
                  <h3 className="w-full font-bold">Make a Catalog Item From a Custom Line</h3>
                  <input type="hidden" name="orderId" value={o.id} />
                  <label className="block"><span className="label">Line</span>
                    <select name="serviceId" className="input" required>{lines.map((l) => <option key={l.id} value={l.id}>{l.name} ({formatMoney(l.amountCents)})</option>)}</select>
                  </label>
                  <label className="block"><span className="label">Category</span>
                    <select name="categoryId" className="input" required>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                  </label>
                  <button className="btn-ghost" type="submit">Add to Catalog (Turned Off)</button>
                </form>
              )}
            </section>
          );
        })())}
        {staff.role !== "delivery" && (await (async () => {
          // New plan A293 / CR-B52 and A294 (Dec 3, 2026): Duplicate Order (choose the parts) and Save Items as a Template;
          // orderDuplicateOn and orderTemplatesOn (both Off). Only opens New Booking filled in; this order is only read.
          const oc = await import("@/lib/order-copy");
          const st = (await getSettings()) as unknown as Record<string, unknown>;
          const dupOn = oc.orderDuplicateOn(st);
          const tplOn = oc.orderTemplatesOn(st);
          if (!dupOn && !tplOn) return null;
          const sp = (await searchParams) ?? {};
          const { trustedMsg } = await import("@/lib/url-message");
          const msg = trustedMsg(sp.dup, sp.dups);
          const { saveTemplateFromOrderAction } = await import("../../pos/template-actions");
          return (
            <section id="duplicate-order" className="card mb-5 p-4 text-sm" data-duplicate-order>
              <h2 className="mb-2 text-lg font-extrabold">Duplicate Order</h2>
              {msg && <p className="mb-2 font-semibold">{msg}</p>}
              {dupOn && (
                <form action="/admin/pos" method="get" className="flex flex-wrap items-center gap-3" data-duplicate-form>
                  <input type="hidden" name="copy" value={o.id} />
                  {oc.COPY_PARTS.map(([k, label]) => (
                    <label key={k} className="flex items-center gap-1"><input type="checkbox" name="part" value={k} defaultChecked /> {label}</label>
                  ))}
                  <button className="btn-ghost" type="submit">Open New Booking with These</button>
                </form>
              )}
              {tplOn && (
                <form action={saveTemplateFromOrderAction} className="mt-3 flex flex-wrap items-end gap-2" data-template-form>
                  <input type="hidden" name="orderId" value={o.id} />
                  <label className="block"><span className="label">Template Name</span><input name="name" maxLength={80} required className="input" /></label>
                  <button className="btn-ghost" type="submit">Save Items as a Template</button>
                </form>
              )}
            </section>
          );
        })())}
        {await (async () => {
          // New plan CR-8-2 (Dec 3, 2026): a QR code of this order's pay link while something is still due; payQrOn (Off)
          const pq = await import("@/lib/pay-qr");
          if (!pq.payQrOn((await getSettings()) as unknown as Record<string, unknown>) || due <= 0 || o.status === "CANCELLED") return null;
          const svg = await pq.payQrSvg((await import("@/lib/rental-terms")).payPageLink(o.id));
          return (
            <section id="pay-qr" className="card mb-5 flex flex-wrap items-center gap-4 p-4" data-pay-qr aria-label="Pay link QR code">
              <div className="h-36 w-36 shrink-0 rounded bg-white p-1" role="img" aria-label="QR code of this order's pay link" dangerouslySetInnerHTML={{ __html: svg }} />
              <div className="text-sm">
                <h2 className="text-lg font-extrabold">Pay Link QR Code</h2>
                <p className="text-muted">The customer scans this with their phone camera to open this order's own pay page (the same link you text or email). Still due: {formatMoney(due)}.</p>
              </div>
            </section>
          );
        })()}
        {await (async () => {
          // New plan CR-20-2 (Dec 3, 2026): pause this order's automatic messages, while messagePauseOn is on (Off)
          const MP = await import("@/lib/message-pause");
          if (!MP.messagePauseOn((await getSettings()) as unknown as Record<string, unknown>)) return null;
          const paused = await MP.isPaused(o.id);
          const { setMessagePauseAction } = await import("./message-pause-actions");
          const canSave = staff.role === "owner" || staff.role === "secretary";
          return (
            <form id="message-pause" action={setMessagePauseAction} className="card mb-5 flex flex-wrap items-center gap-3 p-4" data-message-pause={paused ? "paused" : "on"}>
              <input type="hidden" name="orderId" value={o.id} />
              <input type="hidden" name="pause" value={paused ? "0" : "1"} />
              <span className="text-sm"><b>Automatic Messages:</b> {paused ? "paused for this order (reminders and the review request are skipped)" : "on"}</span>
              {canSave && <button className="btn-ghost text-sm">{paused ? "Resume Automatic Messages" : "Pause Automatic Messages"}</button>}
            </form>
          );
        })()}
        {await (async () => {
          // New plan A458: the setup surface and its free accessories (names and counts only; set on New Booking or Edit Order)
          const line = (await import("@/lib/surface-rules")).surfaceStopLine(o.eventDetails);
          if (!line) return null;
          return (
            <div className="card mb-5 p-4 text-sm" data-order-surface-accessories>
              <p className="font-semibold">{line}</p>
              <p className="text-xs text-muted">Free equipment for the crew; not on the bill. Change the surface with Edit Order.</p>
            </div>
          );
        })()}
        {await (async () => {
          // New plan CR-A-315 (Dec 3, 2026): a note the customer sees on the pay page, apart from the staff notes; customerNoteOn
          const cn = await import("@/lib/customer-note");
          if (!cn.customerNoteOn((await getSettings()) as unknown as Record<string, unknown>)) return null;
          const { saveCustomerNoteAction } = await import("./customer-note-actions");
          const canSave = staff.role === "owner" || staff.role === "secretary";
          return (
            <form id="customer-note" action={saveCustomerNoteAction} className="card mb-5 grid gap-2 p-5" data-customer-note>
              <h2 className="font-bold">Note for the Customer</h2>
              <p className="text-xs text-muted">Shown to the customer on the pay page exactly as typed. The order notes above stay staff only.</p>
              <input type="hidden" name="orderId" value={o.id} />
              <textarea name="customerNote" aria-label="Note for the Customer" defaultValue={o.customerNote ?? ""} maxLength={cn.CUSTOMER_NOTE_MAX} rows={3} disabled={!canSave} className="input" />
              {canSave && <button className="btn-ghost w-fit">Save Note for the Customer</button>}
            </form>
          );
        })()}
        {staff.role === "owner" && (await (async () => {
          // Payments decision Y2: delivery price by hand, Owner only, while the switch in All settings is on (off to start)
          const DO = await import("@/lib/delivery-override");
          if (!(await DO.deliveryOverrideOn())) return null;
          const hand = await DO.deliveryOverrideEntry(o.id);
          const blocked = o.status === "CANCELLED" ? "This order is cancelled." : o.paidCents > 0 ? "A payment was made on this order: nothing is charged or refunded here." : null;
          return <DeliveryOverridePanel orderId={o.id} deliveryCents={o.deliveryFeeCents} hand={hand ? { cents: hand.cents, reason: hand.reason } : null} blocked={blocked} />;
        })())}
        {await (async () => {
          // Delivery info (decision 13 part 4, Nov 30, 2026, 10:44 PM ET): every order, any office staff member
          const { lastDeliveryInfoEdit } = await import("@/lib/delivery-info");
          const last = await lastDeliveryInfoEdit(o.id);
          return <DeliveryInfoPanel orderId={o.id} text={o.deliveryInfo ?? ""} lastEdit={last ? `Last changed${last.by ? ` by ${last.by}` : ""}${last.at ? ` on ${last.at}` : ""}.` : null} />;
        })()}
        {!["CANCELLED", "HOLD_EXPIRED"].includes(o.status) && <ChangedTimePanel orderId={o.id} time={o.deliveryTime ?? ""} />}
        {await (async () => {
          // Payments second step: the payment link as a QR code to scan in the office (payLinkQrOn, Off = today)
          const svg = await (await import("@/lib/pay-link-qr")).payLinkQrSvg((await getSettings()) as unknown as Record<string, unknown>, { id: o.id, status: o.status, dueCents: due });
          if (!svg) return null;
          return (
            <div className="card mb-4 p-5" data-pay-link-qr>
              <h2 className="mb-2 text-lg font-bold">Payment Link QR Code</h2>
              <p className="mb-3 text-sm text-muted">The customer scans it to open the same payment page as the texted link. Nothing is sent and nothing is charged here.</p>
              <div className="mx-auto w-[220px]" dangerouslySetInnerHTML={{ __html: svg }} />
            </div>
          );
        })()}
        {await (async () => {
          // Payments, the approved list of 26 (Dec 3, 2026): each part only while its own switch is On (all Off = today)
          const { default: MorePaymentPanel } = await import("./MorePaymentPanel");
          const s = (await getSettings()) as unknown as Record<string, unknown>;
          const pm = await import("@/lib/payment-methods");
          const methods = pm.recordOptions(pm.parseMethods(s.paymentMethodList as never), { bank: (await import("@/lib/offline-payments")).bankTransferOn(s) }).map((m) => ({ value: m.value, label: m.label }));
          return <MorePaymentPanel o={{ id: o.id, status: o.status, customerId: o.customerId ?? null, totalCents: o.totalCents, subtotalCents: o.subtotalCents, paidCents: o.paidCents, eventDate: String(o.eventDate), poNumber: o.poNumber ?? null, depositOverrideCents: o.depositOverrideCents ?? null, paymentPolicyId: o.paymentPolicyId ?? null, cashHidden: o.cashHidden ?? false }} st={s} role={staff.role} due={due} methods={methods} />;
        })()}
        <OrderActions
          rentalTimes={(await import("@/lib/rental-days")).rentalTimes((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>)}
          orderId={o.id}
          status={o.status}
          due={due}
          cardOffer={await (async () => {
            // Books request B-20 (Dec 3, 2026): Charge Card Now offers the deposit while deposits are active (else the balance, as today)
            const DR = await import("@/lib/deposit-rules");
            const st = (await getSettings()) as unknown as Record<string, unknown>;
            const cents = DR.cardOfferCents(o, due, st);
            return cents < due ? { cents, dueDate: DR.writtenDay(DR.balanceDueDate(o.eventDate, st)) } : null;
          })()}
          hasPhone={Boolean(customer?.phone)}
          deliveryAddress={o.deliveryAddress ?? ""}
          unitNotVerified={o.unitNotVerified}
          deliveryTime={o.deliveryTime ?? ""}
          notes={o.notes ?? ""}
          holdExpiresAt={o.holdExpiresAt?.toISOString() ?? null}
          canChargeCard={await (await import("@/lib/staff-perms")).can(staff, "action:charge")}
          canChargeCardNow={(await (await import("@/lib/staff-perms")).can(staff, "action:charge")) && (await import("@/lib/money-alternatives")).chargeCardNowRoleOk((await getSettings()) as unknown as Record<string, unknown>, staff.role)}
          chargeAnyAmount={(await import("@/lib/money-alternatives")).chargeAnyAmountAllowed((await getSettings()) as unknown as Record<string, unknown>, staff.role)}
          canRecordPayments={await (await import("@/lib/staff-perms")).can(staff, "action:recordPayments")}
          paidCents={o.paidCents}
          homeAddress={customer?.address ?? null}
          canRefund={await (await import("@/lib/refund-anytime")).canRefund(staff)}
          recordMethods={(await import("@/lib/payment-methods")).recordOptions((await import("@/lib/payment-methods")).parseMethods((await getSettings()).paymentMethodList), { bank: (await import("@/lib/offline-payments")).bankTransferOn((await getSettings()) as unknown as Record<string, unknown>) })}
          referenceMethods={await (async () => {
            const off = await import("@/lib/offline-payments");
            const st = (await getSettings()) as unknown as Record<string, unknown>;
            return off.OFFLINE_METHODS.filter((m) => off.referenceNeeded(st, m));
          })()}
        />
      </div>
    </div>
  );
}

/** Deep check A-11 (Dec 3, 2026): with the Owner's switch on, a Confirmed order with money still owed says so. */
async function unpaidConfirmedBadge(o: { id: number; status: string; totalCents: number | null; subtotalCents: number; paidCents: number; refundDueAgainCents?: number | null }) {
  const st = (await (await import("@/lib/setting-options")).settingsForOrder(o.id, "admin")) as unknown as Record<string, unknown>;
  if (!(st.confirmUnpaidNeedsReason === true || st.confirmUnpaidNeedsReason === "true") || o.status !== "CONFIRMED") return null;
  if ((await import("@/lib/balance-due")).balanceDueCents(o) <= 0) return null;
  return <span className="ml-2 inline-block rounded-full bg-yellow-100 px-3 py-1 text-xs font-bold text-yellow-900" data-unpaid-confirmed>Confirmed Without Full Payment</span>;
}
