"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Deep check W-09 (only while Admin "siteVisitsOn" is on, live site): counts a page view and taps on a phone or text
 * link. No cookies, no storage, nothing about the visitor is sent: only which of the three it was. Not on Admin pages.
 */
export default function VisitBeacon({ detail = false }: { detail?: boolean }) {
  const path = usePathname() ?? "";
  // not on Admin, nor on a customer's private links (pay, paid, invoice, unsubscribe): those are not website visits (audit Dec 3)
  const skip = /^\/(admin|pay|paid|invoice|unsubscribe)(\/|$)/.test(path);
  useEffect(() => {
    if (skip) return;
    const send = (k: string, p?: string) => {
      const body = JSON.stringify(p === undefined ? { k } : { k, p });
      if (!navigator.sendBeacon?.("/api/visit", new Blob([body], { type: "application/json" }))) void fetch("/api/visit", { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => undefined);
    };
    send("view");
    if (detail) send("page", path); // coverage A383 (switch siteVisitDetailOn): which page, never who
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      const h = a?.getAttribute("href") ?? "";
      if (h.startsWith("tel:")) send("call");
      else if (h.startsWith("sms:")) send("text");
      if (detail && h) send("click", h); // coverage A492: where the tapped link goes, never who tapped
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [path, skip, detail]);
  return null;
}
