"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import BillingAddressBoxes from "@/components/staff/BillingAddressBoxes";
import CardPaymentWatcher from "@/components/staff/CardPaymentWatcher";
import type { BillingInput } from "@/lib/billing-address";
import { orderPath } from "@/lib/order-path";
import { chargeCardNowAction } from "../orders/actions";
import { refundAction } from "../orders/[id]/stripe-actions";
import { chargeSavedCardAction } from "../owner-settings/saved-card/actions";

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

/**
 * Edit order, after Save (Abraham, Nov 30, 2026, 10:05 PM ET). Nothing is charged or refunded by itself:
 * - Added items: only the difference is asked for. "Charge $X to the card ending NNNN for the added items?" with
 *   Confirm and Cancel, then the existing Charge card now (Payments): no card is saved here, so the card is typed on
 *   Sola's secure page for exactly that amount. The order page keeps the payment link and the other ways to pay.
 * - Items taken off: the refund question in Abraham's words (refundQuestion), Confirm runs the existing refund (Owner).
 */
export default function EditMoneyPanel(props: { orderId: number; paidCents: number; chargeCents: number; refundCents: number; refundQuestion?: string; refundQuestionCents?: number; cardLast4: string | null; isOwner: boolean; deliveryAddress: string | null; homeAddress: string | null; savedCardLast4?: string | null }) {
  const [pending, start] = useTransition();
  const [ask, setAsk] = useState<"charge" | "refund" | "saved" | null>(null);
  const [savedDone, setSavedDone] = useState(false);
  const [billing, setBilling] = useState<BillingInput | null>(null);
  const [card, setCard] = useState<{ url: string; cents: number } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [refunded, setRefunded] = useState(false);
  // Website-First (Dec 3, 2026): shown only when the Admin switch Refund Needs a Reason is On and the refund asked for it
  const [needReason, setNeedReason] = useState(false);
  const [reason, setReason] = useState("");
  const chargeQuestion = `Charge ${money(props.chargeCents)} to ${props.cardLast4 ? `the card ending ${props.cardLast4}` : "the card"} for the added items?`;

  if (props.chargeCents > 0)
    return (
      <div className="mt-3 space-y-2 rounded-xl border-2 border-navy bg-white p-3 text-sm text-navy" data-edit-charge>
        <p className="font-bold" data-edit-balance>Balance Due for the Added Items: {money(props.chargeCents)}</p>
        {!card && ask !== "charge" && (
          <button type="button" className="btn w-full" onClick={() => setAsk("charge")} data-edit-charge-button>
            Charge Card Now ({money(props.chargeCents)})
          </button>
        )}
        {/* Q23: option On, a card saved on this booking: the exact amount, then Confirm (B-21: the server returns the card only to the Owner or someone with "Money and charges") */}
        {props.savedCardLast4 !== undefined && props.savedCardLast4 !== null && !savedDone && !card && ask !== "saved" && (
          <button type="button" className="btn-secondary w-full" onClick={() => setAsk("saved")} data-edit-saved-card-button>
            Charge Saved Card Ending {props.savedCardLast4} ({money(props.chargeCents)})
          </button>
        )}
        {ask === "saved" && (
          <div role="alertdialog" aria-label="Confirm saved card charge" className="space-y-2" data-edit-saved-card-confirm>
            <p className="font-bold">{`Charge ${money(props.chargeCents)} to the saved card ending ${props.savedCardLast4} for the added items?`}</p>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn-dark !py-1.5"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await chargeSavedCardAction(props.orderId, props.chargeCents);
                    setMsg(r);
                    if (r.ok) setSavedDone(true);
                    setAsk(null);
                  })
                }
              >
                Confirm
              </button>
              <button type="button" className="btn-ghost !py-1.5" disabled={pending} onClick={() => setAsk(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {ask === "charge" && !card && (
          <div role="alertdialog" aria-label="Confirm charge" className="space-y-2" data-edit-charge-confirm>
            <BillingAddressBoxes deliveryAddress={props.deliveryAddress} homeAddress={props.homeAddress} value={billing} onChange={setBilling} />
            <p className="font-bold">{chargeQuestion}</p>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn-dark !py-1.5"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await chargeCardNowAction(props.orderId, (props.chargeCents / 100).toFixed(2), billing);
                    setMsg(r);
                    if (r.ok && r.cardUrl) setCard({ url: r.cardUrl, cents: r.cardCents ?? props.chargeCents });
                    setAsk(null);
                  })
                }
              >
                Confirm
              </button>
              <button type="button" className="btn-ghost !py-1.5" disabled={pending} onClick={() => setAsk(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {card && (
          <>
            <a href={card.url} target="_blank" rel="noopener noreferrer" className="btn block w-full py-3 text-center" data-pos-card-page>
              Open the secure card page ({money(card.cents)})
            </a>
            <CardPaymentWatcher orderId={props.orderId} startPaidCents={props.paidCents} />
          </>
        )}
        {msg && <p className={`font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral-dark"}`}>{msg.message}</p>}
        <Link className="underline" href={orderPath(props.orderId)}>Open order for a payment link or another way to pay</Link>
      </div>
    );

  if (props.refundCents > 0)
    return (
      <div className="mt-3 space-y-2 rounded-xl border-2 border-coral bg-[#FDF1EF] p-3 text-sm" data-edit-refund>
        <p className="font-bold">Paid {money(props.refundCents)} above the new total. Nothing was refunded.</p>
        {props.isOwner && props.refundQuestion && !refunded && (
          <div role="alertdialog" aria-label="Confirm refund" data-edit-refund-confirm>
            <p className="font-bold">{props.refundQuestion}</p>
            {needReason && (
              <label className="mt-2 block">
                <span className="font-semibold">Reason for the Refund</span>
                <input className="input mt-1 w-full" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} data-edit-refund-reason />
              </label>
            )}
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className="btn-dark !py-1.5"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await refundAction(props.orderId, "part", ((props.refundQuestionCents ?? props.refundCents) / 100).toFixed(2), undefined, reason);
                    if (r.needReason) setNeedReason(true);
                    setMsg(r);
                    if (r.ok) setRefunded(true);
                  })
                }
              >
                Confirm
              </button>
              <button type="button" className="btn-ghost !py-1.5" disabled={pending} onClick={() => setRefunded(true)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {!props.isOwner && <p>Refund it with the refund box on the order page (the Owner, or a Secretary the Owner allowed to refund).</p>}
        {msg && <p className={`font-semibold ${msg.ok ? "text-[#13895C]" : "text-coral-dark"}`}>{msg.message}</p>}
        <Link className="underline" href={orderPath(props.orderId)}>Open Order</Link>
      </div>
    );
  return null;
}
