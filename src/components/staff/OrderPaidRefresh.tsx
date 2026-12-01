"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { cardPaymentStatusAction } from "@/app/admin/(app)/orders/actions";

/**
 * Hark for Abraham, Nov 30, 2026, 10:21 PM ET: an order page open while the customer pays (payment link, phone) turns
 * Paid and Confirmed by itself. While the order waits for payment, this asks every 15 seconds (for up to 30 minutes)
 * whether money came in; each ask also reads Sola's own report, so a sale whose notice never came is recorded too. As
 * soon as the paid amount changes, the page reloads its data. Shows nothing.
 */
export default function OrderPaidRefresh({ orderId, paidCents }: { orderId: number; paidCents: number }) {
  const router = useRouter();
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    const tick = async () => {
      if (stop) return;
      try {
        const r = await cardPaymentStatusAction(orderId);
        if (stop) return;
        if (r.paidCents !== paidCents || (r.status && r.status !== "PENDING_PAYMENT")) return router.refresh();
      } catch {
        // try again next time
      }
      if (Date.now() - started < 30 * 60_000) timer = setTimeout(tick, 15_000);
    };
    timer = setTimeout(tick, 15_000);
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [orderId, paidCents, router]);
  return null;
}
