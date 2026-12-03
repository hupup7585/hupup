"use client";

import { useState, useTransition } from "react";
import type { OrderStatus } from "@/lib/db/schema";
import { chargeCardNowAction, recordPaymentAction, sendPayLinkAction, updateDetailsAction, updateStatusAction, type ActionResult, type CardResult } from "../actions";
import { DELIVERY_WINDOW, PICKUP_BY } from "@/lib/rental-days";
import CardPaymentWatcher from "@/components/staff/CardPaymentWatcher";
import BillingAddressBoxes from "@/components/staff/BillingAddressBoxes";
import type { BillingInput } from "@/lib/billing-address";
import RefundQuestion from "@/components/staff/RefundQuestion";
import { refundOfferAction } from "./cancel-refund-actions";
import type { RefundOffer } from "@/lib/cancel-refund-words";

/** What a method key is recorded as: the built-in keys as they are, the Owner's own methods (m...) as "other". */
const recordedAs = (key: string, list?: { value: string }[]) => (/^m[a-z0-9]/.test(key) && (list ?? []).some((m) => m.value === key) ? "other" : key);

const NEXT: { status: OrderStatus; label: string; cls: string }[] = [
  { status: "CONFIRMED", label: "Confirmed", cls: "btn-ghost" },
  { status: "DELIVERED", label: "Delivered", cls: "btn-ghost" },
  { status: "PICKED_UP", label: "Picked up", cls: "btn-ghost" },
  { status: "CANCELLED", label: "Cancel order", cls: "btn-ghost !text-coral" },
];

export default function OrderActions(props: {
  /** Item 42: Delivery settings > Rental days (default today's 9:00 AM – 12:00 PM and 9:00 AM) */
  rentalTimes?: { window: string; pickupBy: string };
  orderId: number;
  status: OrderStatus;
  due: number;
  hasPhone: boolean;
  deliveryAddress: string;
  deliveryTime: string;
  notes: string;
  holdExpiresAt: string | null;
  unitNotVerified?: boolean;
  /** Charge card now: Owner and Secretary only (never Delivery) */
  canChargeCard?: boolean;
  /** Books request B-20: the deposit Charge Card Now offers (deposits active and not reached yet); null = the balance due */
  cardOffer?: { cents: number; dueDate: string } | null;
  /** Y42 "Owner only" (Off = today): Charge card now itself; missing = canChargeCard */
  canChargeCardNow?: boolean;
  /** Y42 "any amount" (Off = today): the Owner may charge over the balance due after typing the amount again */
  chargeAnyAmount?: boolean;
  /** deep check AD-04 (b): record cash, check and other payments, not card ones */
  canRecordPayments?: boolean;
  /** What was paid on the order when the page opened (the card page watcher shows the new payment) */
  paidCents?: number;
  /** The customer's saved home address (the billing box "... the home address") */
  homeAddress?: string | null;
  /** Owner, or a Secretary the Owner allowed to refund: a cancel asks to refund the card money (Nov 30, 2026, 10:05 PM ET) */
  canRefund?: boolean;
  /** Item 59: "Record a payment" methods from General settings > Payment Methods (missing = today's five) */
  recordMethods?: { value: string; label: string }[];
  /** Website-First p7 (offlineReferenceRequired, "never" = today): the methods whose payment needs a reference */
  referenceMethods?: string[];
}) {
  const [refundAsk, setRefundAsk] = useState<RefundOffer | null>(null);
  // Books request B-20: the deposit is offered while deposits are active (cardOffer); else the balance due, as today
  const [cardAmount, setCardAmount] = useState(props.cardOffer ? (props.cardOffer.cents / 100).toFixed(2) : props.due > 0 ? (props.due / 100).toFixed(2) : "");
  const [card, setCard] = useState<CardResult | null>(null);
  const [cardConfirm, setCardConfirm] = useState("");
  const overDue = Boolean(props.chargeAnyAmount) && Math.round(Number(cardAmount.replace(/[$,\s]/g, "")) * 100) > props.due;
  const [billing, setBilling] = useState<BillingInput | null>(null);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [amount, setAmount] = useState(props.due > 0 ? (props.due / 100).toFixed(2) : "");
  const [method, setMethod] = useState(props.recordMethods?.find((m) => props.canChargeCard || m.value !== "sola")?.value ?? "cash");
  const [solaRef, setSolaRef] = useState("");
  const [offRef, setOffRef] = useState("");
  const [reason, setReason] = useState("");
  const run = (fn: () => Promise<ActionResult>) => start(async () => setMsg(await fn()));

  return (
    <div className="space-y-5">
      <div className="card p-5">
        <h2 className="mb-3 font-bold">Update Status</h2>
        {props.holdExpiresAt && (props.status === "PENDING_PAYMENT" || props.status === "HOLD") && (
          <p className="mb-3 text-sm font-semibold text-navy" data-hold-end>
            Hold ends at {new Date(props.holdExpiresAt).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })}. If it is not paid by then, the items are released by themselves. Mark Confirmed to keep it anyway.
          </p>
        )}
        <input className="input mb-2" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for the change (needed to cancel)" aria-label="Reason for the change" data-status-reason />
        <div className="grid grid-cols-2 gap-2">
          {NEXT.filter((n) => n.status !== props.status).map((n) => (
            <button
              key={n.status}
              className={n.cls}
              disabled={pending}
              onClick={() => {
                if (n.status === "CANCELLED" && !reason.trim()) return setMsg({ ok: false, message: "Please write the reason for cancelling." });
                if (n.status === "CANCELLED" && !confirm("Cancel this order and free the items?")) return;
                run(async () => {
                  const r = await updateStatusAction(props.orderId, n.status, reason);
                  if (r.ok) setReason("");
                  // Decision (Abraham, Nov 30, 2026, 10:05 PM ET): right after the cancel, the Owner is asked to refund the card money
                  if (r.ok && n.status === "CANCELLED" && props.canRefund) {
                    const offer = await refundOfferAction(props.orderId);
                    if (offer && offer.cards.length) setRefundAsk(offer);
                  }
                  return r;
                });
              }}
            >
              {n.label}
            </button>
          ))}
        </div>
        {refundAsk && <RefundQuestion offer={refundAsk} mode="cancel" />}
      </div>

      <div className="card p-5">
        <h2 className="mb-3 font-bold">Payment</h2>
        <button className="btn-dark mb-4 w-full" disabled={pending} onClick={() => (!props.hasPhone ? setMsg({ ok: false, message: "This customer has no mobile number. Add it on the customer, then send the link." }) : props.due <= 0 ? setMsg({ ok: false, message: "Nothing is left to pay on this order." }) : run(() => sendPayLinkAction(props.orderId)))}>
          Send Payment Link by Text
        </button>
        {(props.canChargeCardNow ?? props.canChargeCard) && (
          <div className="mb-4 rounded-lg border border-black/10 p-3" data-charge-card>
            <div className="mb-2">
              <BillingAddressBoxes deliveryAddress={props.deliveryAddress || null} homeAddress={props.homeAddress ?? null} value={billing} onChange={setBilling} />
            </div>
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <input className="input" value={cardAmount} onChange={(e) => setCardAmount(e.target.value)} placeholder="Amount" inputMode="decimal" aria-label="Amount to charge" />
              <button
                className="btn-dark"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    setCard(null);
                    const r = overDue ? await chargeCardNowAction(props.orderId, cardAmount, billing, cardConfirm) : await chargeCardNowAction(props.orderId, cardAmount, billing);
                    setMsg({ ok: r.ok, message: r.message });
                    if (r.ok && r.cardUrl) setCard(r);
                  })
                }
              >
                Charge Card Now
              </button>
            </div>
            {props.cardOffer && <p className="mt-2 text-xs text-muted" data-card-deposit>The deposit is ${(props.cardOffer.cents / 100).toFixed(2)}. The rest, ${((props.due - props.cardOffer.cents) / 100).toFixed(2)}, is due by {props.cardOffer.dueDate}.</p>}
            {overDue && (
              <label className="mt-2 block" data-charge-any-amount>
                <span className="text-xs font-semibold text-coral-dark">More than the balance due (Owner only): type the amount again to confirm.</span>
                <input className="input mt-1" value={cardConfirm} onChange={(e) => setCardConfirm(e.target.value)} inputMode="decimal" aria-label="Type the Amount Again to Confirm" />
              </label>
            )}
            <p className="mt-2 text-xs text-slate-500">Opens Sola&apos;s secure card page for this order. Type the customer&apos;s card there. The order shows Paid as soon as Sola approves it.</p>
            {card?.cardUrl && (
              <a href={card.cardUrl} target="_blank" rel="noopener noreferrer" className="btn mt-3 block w-full py-3 text-center" data-order-card-page>
                Open the Secure Card Page (${((card.cardCents ?? 0) / 100).toFixed(2)})
              </a>
            )}
            {card?.cardUrl && <CardPaymentWatcher orderId={props.orderId} startPaidCents={props.paidCents ?? 0} />}
          </div>
        )}
        {/* roles and permissions (Dec 1, 2026): recording a payment is part of Money and charges */}
        {(props.canChargeCard || props.canRecordPayments) && (
          <>
        <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
          <input className="input" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount" inputMode="decimal" />
          <select aria-label="Payment Method" className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
            {(props.recordMethods ?? [{ value: "cash", label: "Cash" }, { value: "check", label: "Check" }, { value: "zelle", label: "Zelle" }, { value: "sola", label: "Card (Sola)" }, { value: "other", label: "Other" }]).filter((m) => props.canChargeCard || m.value !== "sola").map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
          <button className="btn-ghost" disabled={pending} onClick={() => run(() => (props.referenceMethods?.length ? recordPaymentAction(props.orderId, amount, method, solaRef, offRef) : recordPaymentAction(props.orderId, amount, method, solaRef)))}>Record</button>
        </div>
        {/* U5 (Nov 29, 2026): a card payment needs its Sola reference, so Sola's own notice for it is not counted again */}
        {method === "sola" && (
          <label className="mt-2 block" data-sola-ref>
            <span className="label">Sola Reference Number (Ref # in Sola)</span>
            <input className="input" value={solaRef} onChange={(e) => setSolaRef(e.target.value)} inputMode="numeric" placeholder="For example 123456789" />
          </label>
        )}
        {/* Website-First p7 (Dec 3, 2026): shown only when the Owner's switch asks a reference for this method */}
        {props.referenceMethods?.includes(recordedAs(method, props.recordMethods)) && (
          <label className="mt-2 block" data-offline-ref>
            <span className="label">Reference Number (Check, Transfer or Receipt)</span>
            <input className="input" value={offRef} onChange={(e) => setOffRef(e.target.value)} maxLength={60} />
          </label>
        )}
          </>
        )}
      </div>

      <form className="card space-y-3 p-5" action={(fd) => run(() => updateDetailsAction(props.orderId, fd))}>
        <h2 className="font-bold">Delivery Details</h2>
        <div>
          <label className="label flex items-center gap-2">
            Address
            {/* Nov 25, 2026: the caller said no unit and the directory has no household there; confirm before delivery */}
            {props.unitNotVerified && <span data-unit-not-verified className="rounded bg-sun px-1.5 text-xs font-bold text-navy">Unit not verified</span>}
          </label>
          <input name="deliveryAddress" defaultValue={props.deliveryAddress} className="input" />
        </div>
        <p className="text-sm text-muted">Delivery {props.rentalTimes?.window ?? DELIVERY_WINDOW} · pickup by {props.rentalTimes?.pickupBy ?? PICKUP_BY} (whole rental days)</p>
        {/* Admin bug 3: the box shows the saved notes again after a save (keyed on them), so a second save starts from them */}
        <div><label className="label">Private Notes (Staff Only)</label><textarea key={props.notes ?? ""} name="notes" defaultValue={props.notes} rows={3} className="input" aria-label="Private Notes (Staff Only)" /><input type="hidden" name="notesBefore" value={props.notes ?? ""} /></div>
        <button className="btn-dark w-full" disabled={pending}>Save</button>
      </form>

      {msg && <p className={`rounded-xl p-3 text-sm font-semibold ${msg.ok ? "bg-mint/15 text-[#13895C]" : "bg-coral/10 text-coral-dark"}`}>{msg.message}</p>}
    </div>
  );
}
