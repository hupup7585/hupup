"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Calls on the Line: a quiet check every 15 seconds, only while the tab is in view and in use (Neon free plan, Nov 26, 2026). */
export default function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    let lastUse = Date.now();
    const used = () => (lastUse = Date.now());
    const events = ["mousemove", "keydown", "pointerdown", "scroll", "visibilitychange"] as const;
    events.forEach((e) => window.addEventListener(e, used, { passive: true }));
    const t = setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() - lastUse < 20 * 60_000) router.refresh();
    }, 15_000);
    return () => {
      clearInterval(t);
      events.forEach((e) => window.removeEventListener(e, used));
    };
  }, [router]);
  return null;
}
