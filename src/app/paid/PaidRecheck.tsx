"use client";

import { useEffect } from "react";

/**
 * Abraham, Nov 30, 2026, 12:44 AM ET: while the payment is not recorded yet, /paid checks again every 5 seconds for up
 * to 1 minute (12 checks), then stops. Each check is a fresh page load, so the confirmed line can appear only from the
 * server, once the payment is recorded on the order.
 */
export default function PaidRecheck({ tries }: { tries: number }) {
  useEffect(() => {
    if (tries >= 12) return;
    const t = setTimeout(() => {
      const u = new URL(window.location.href);
      u.searchParams.set("w", String(tries + 1));
      window.location.replace(u.toString());
    }, 5000);
    return () => clearTimeout(t);
  }, [tries]);
  return null;
}
