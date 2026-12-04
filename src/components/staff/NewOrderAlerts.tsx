"use client";

import { useEffect, useState } from "react";

/**
 * New plan A526 (browserAlertsOn, Off): while an Admin page is open, checks once a minute for new website orders and
 * inquiries and shows a browser pop-up for each (the staff member allows pop-ups in their own browser). Free; no push
 * service. Rendered only while the switch is On.
 */
export default function NewOrderAlerts() {
  const [perm, setPerm] = useState<string>("default");
  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPerm("unsupported");
      return;
    }
    setPerm(Notification.permission);
    let since = new Date().toISOString();
    const seen = new Set<string>();
    const tick = async () => {
      try {
        const r = await fetch(`/api/admin/new-alerts?since=${encodeURIComponent(since)}`, { cache: "no-store" });
        if (!r.ok) return;
        const j = (await r.json()) as { now: string; items: { key: string; title: string; body: string; href: string }[] };
        since = j.now;
        for (const it of j.items) {
          if (seen.has(it.key)) continue;
          seen.add(it.key);
          if (Notification.permission !== "granted") continue;
          const n = new Notification(it.title, { body: it.body, tag: it.key });
          n.onclick = () => {
            window.focus();
            window.location.href = it.href;
          };
        }
      } catch {
        /* offline for a moment: the next minute tries again */
      }
    };
    // Neon free plan (as the Inbox's quiet check): only while someone uses this Admin tab; 20 minutes after the last
    // mouse move, tap or key the checks stop (the database can sleep) until someone uses the page again
    let lastUse = Date.now();
    const used = () => (lastUse = Date.now());
    const events = ["mousemove", "keydown", "pointerdown", "scroll", "visibilitychange"] as const;
    events.forEach((e) => window.addEventListener(e, used, { passive: true }));
    const t = setInterval(() => {
      if (Date.now() - lastUse < 20 * 60_000) void tick();
    }, 60_000);
    return () => {
      clearInterval(t);
      events.forEach((e) => window.removeEventListener(e, used));
    };
  }, []);
  if (perm === "granted" || perm === "unsupported") return null;
  return (
    <p className="mb-3 text-sm" data-new-order-alerts>
      {perm === "denied" ? (
        "Pop-ups for new website orders are blocked in this browser. Allow them in the browser settings to see them."
      ) : (
        <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={async () => setPerm(await Notification.requestPermission())}>
          Allow Pop-Ups for New Website Orders
        </button>
      )}
    </p>
  );
}
