"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Deep check W-02 (Dec 2, 2026), only while Admin "payLinkRealOpenOnly" is On: tells us the payment link is really open
 * on a screen (preview robots never run this). mode "page": once the page is visible and the customer touches, scrolls
 * or types. mode "card": as soon as it is visible, then on to the secure card page (go). No words on screen.
 */
export default function LinkSeen({ orderId, token, mode, go }: { orderId: number; token: string; mode: "page" | "card"; go?: string }) {
  const router = useRouter();
  useEffect(() => {
    let sent = false;
    const send = async () => {
      if (sent || document.visibilityState !== "visible") return;
      sent = true;
      off();
      try {
        // the order number (1000 + id) in the address, like every pay link
        const r = await fetch(`/pay/${1000 + orderId}/seen`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ t: token, mode }), keepalive: true });
        const j = r.ok ? ((await r.json()) as { changed?: boolean }) : {};
        if (go) window.location.replace(go);
        else if (j.changed) router.refresh();
      } catch {
        if (go) window.location.replace(go);
      }
    };
    const events = mode === "card" ? ["visibilitychange"] : ["pointerdown", "touchstart", "scroll", "keydown"];
    const off = () => events.forEach((e) => window.removeEventListener(e, send));
    events.forEach((e) => window.addEventListener(e, send, { passive: true }));
    if (mode === "card") void send();
    return off;
  }, [orderId, token, mode, go, router]);
  return <span hidden data-link-seen={mode} />;
}
