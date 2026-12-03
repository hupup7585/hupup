"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Deep check W-09 (only while Admin "siteVisitsOn" is on, live site): counts a page view and taps on a phone or text
 * link. No cookies, no storage, nothing about the visitor is sent: only which of the three it was. Not on Admin pages.
 */
export default function VisitBeacon() {
  const path = usePathname() ?? "";
  // not on Admin, nor on a customer's private links (pay, paid, invoice, unsubscribe): those are not website visits (audit Dec 3)
  const skip = /^\/(admin|pay|paid|invoice|unsubscribe)(\/|$)/.test(path);
  useEffect(() => {
    if (skip) return;
    const send = (k: string) => {
      const body = JSON.stringify({ k });
      if (!navigator.sendBeacon?.("/api/visit", new Blob([body], { type: "application/json" }))) void fetch("/api/visit", { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => undefined);
    };
    send("view");
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      const h = a?.getAttribute("href") ?? "";
      if (h.startsWith("tel:")) send("call");
      else if (h.startsWith("sms:")) send("text");
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [path, skip]);
  return null;
}
