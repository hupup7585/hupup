"use client";

import { useEffect, useRef, useState } from "react";
import { cardPaymentStatusAction } from "@/app/admin/(app)/orders/actions";

/**
 * Abraham, Nov 29, 2026, 7:12 PM: "When I finish an order ... It is paid. It always says ... waiting payment." While
 * Sola's card page is open for an order (New booking's card payment, Charge card now), this asks every 15 seconds,
 * for up to 30 minutes, whether the order is paid; each ask also reads Sola's own report, so an approved sale is
 * recorded even when Sola's notice never comes. Shows Paid as soon as it is.
 */
export default function CardPaymentWatcher({ orderId, startPaidCents = 0 }: { orderId: number; startPaidCents?: number }) {
  const [state, setState] = useState<{ paid: boolean; paidCents: number; dueCents: number } | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const start = useRef(Date.now());
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (stop) return;
      try {
        const r = await cardPaymentStatusAction(orderId);
        if (stop) return;
        const paid = r.paidCents > startPaidCents;
        setState({ paid, paidCents: r.paidCents, dueCents: r.dueCents });
        if (paid) return;
      } catch {
        // try again next time
      }
      if (Date.now() - start.current > 30 * 60_000) return setGaveUp(true);
      timer = setTimeout(tick, 15_000);
    };
    timer = setTimeout(tick, 10_000);
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [orderId, startPaidCents]);
  if (state?.paid)
    return (
      <p role="status" className="mt-2 text-sm font-bold text-[#13895C]" data-card-paid>
        Paid: ${((state.paidCents - startPaidCents) / 100).toFixed(2)} by card (Sola) is recorded on the order.{state.dueCents > 0 ? ` $${(state.dueCents / 100).toFixed(2)} is still due.` : ""}
      </p>
    );
  return (
    <p className="mt-2 text-xs text-muted" data-card-waiting>
      {gaveUp ? "Sola has not approved a payment for this order yet. If the card was charged, open the order: it checks Sola again." : "Waiting for Sola to approve the card. This shows Paid as soon as it does (it checks every 15 seconds)."}
    </p>
  );
}
