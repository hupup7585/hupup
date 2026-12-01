"use client";

import { useState, useTransition } from "react";
import { confirmRefundOfferAction, declineRefundOfferAction } from "@/app/admin/(app)/orders/[id]/cancel-refund-actions";
import { money, refundOfferQuestion, type RefundMode, type RefundOffer } from "@/lib/cancel-refund-words";

/**
 * Decision (Abraham, Nov 30, 2026, 10:05 PM ET): "Refund $X to the card ending NNNN?" with Confirm and Cancel, one line
 * per card, each amount starting at the full card money and lowerable (to keep a cancellation fee). Owner only. Shown
 * right after an order is cancelled; the Admin session's Edit Order screen can show it too (mode "edit").
 */
export default function RefundQuestion(props: { offer: RefundOffer; mode: RefundMode; onDone?: (message: string) => void }) {
  const [amounts, setAmounts] = useState<Record<string, string>>(Object.fromEntries(props.offer.cards.map((c) => [c.ref, (c.defaultCents / 100).toFixed(2)])));
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const cents = (ref: string) => Math.round(Number((amounts[ref] ?? "").replace(/[$,\s]/g, "")) * 100);
  const finish = (r: { ok: boolean; message: string }) => {
    setMsg(r);
    if (r.ok) {
      setDone(true);
      props.onDone?.(r.message);
    }
  };
  return (
    <div role="alertdialog" aria-label="Refund question" className="mt-3 rounded-lg border-2 border-coral bg-[#FDF1EF] p-3" data-cancel-refund>
      {props.offer.cards.map((c) => {
        const x = cents(c.ref);
        return (
          <div key={c.ref} className="mb-2" data-cancel-refund-card={c.ref}>
            <p className="font-bold">{refundOfferQuestion(Number.isFinite(x) && x >= 0 ? x : 0, c.last4)}</p>
            <input className="input mt-1 w-32 !py-1.5 text-sm" inputMode="decimal" value={amounts[c.ref] ?? ""} disabled={pending || done} onChange={(e) => setAmounts({ ...amounts, [c.ref]: e.target.value })} aria-label="Amount to refund" />
          </div>
        );
      })}
      {props.offer.notRefunded.map((l) => (
        <p key={l} className="text-sm font-semibold" data-not-refunded>
          {l}
        </p>
      ))}
      {!done && (
        <div className="mt-2 flex gap-2">
          <button
            className="btn-dark !py-1.5 text-sm"
            disabled={pending}
            onClick={() => {
              const list = props.offer.cards.map((c) => ({ ref: c.ref, cents: cents(c.ref) }));
              const bad = props.offer.cards.find((c, i) => !Number.isFinite(list[i].cents) || list[i].cents < 0 || list[i].cents > c.leftCents);
              if (bad) return setMsg({ ok: false, message: `At most ${money(bad.leftCents)} can be refunded to this card.` });
              start(async () => finish(await confirmRefundOfferAction(props.offer.orderId, list, props.mode)));
            }}
          >
            Confirm
          </button>
          <button className="btn-ghost !py-1.5 text-sm" disabled={pending} onClick={() => start(async () => finish(await declineRefundOfferAction(props.offer.orderId, props.mode)))}>
            Cancel
          </button>
        </div>
      )}
      {msg && <p className={`mt-2 text-sm font-semibold ${msg.ok ? "text-[#13895C]" : "text-[#C83A2F]"}`}>{msg.message}</p>}
    </div>
  );
}
