"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { autoMatchNowAction } from "./automatch-actions";

/**
 * Sola auto-match (Abraham, Dec 3, 2026): while a Card Approved order is open, its Sola sale is looked for every 30
 * seconds for 10 minutes, then every 5 minutes; the page reloads when it was matched (or flagged for staff). Shows
 * nothing of its own.
 */
const FAST_EVERY_MS = 30_000;
const FAST_FOR_MS = 10 * 60_000;
const SLOW_EVERY_MS = 5 * 60_000;

export default function SolaAutoMatchPoller({ orderId }: { orderId: number }) {
  const router = useRouter();
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    const tick = async () => {
      if (stop) return;
      const r = await autoMatchNowAction(orderId).catch(() => ({ changed: false, waiting: true }));
      if (stop) return;
      if (r.changed) return router.refresh();
      if (!r.waiting) return;
      timer = setTimeout(tick, Date.now() - started < FAST_FOR_MS ? FAST_EVERY_MS : SLOW_EVERY_MS);
    };
    timer = setTimeout(tick, 1_000);
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [orderId, router]);
  return null;
}
