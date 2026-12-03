"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { LEAD_PAGES_KEY } from "@/lib/lead-pages";

/** Coverage A493 (switch siteLeadPagesOn, Off): counts this tab's website pages in its session memory only. */
export default function LeadPagesCounter() {
  const path = usePathname() ?? "";
  useEffect(() => {
    if (/^\/(admin|pay|paid|invoice|unsubscribe)(\/|$)/.test(path)) return;
    try {
      const n = Number(sessionStorage.getItem(LEAD_PAGES_KEY) ?? "0");
      sessionStorage.setItem(LEAD_PAGES_KEY, String(Math.min(500, (Number.isFinite(n) ? n : 0) + 1)));
    } catch {
      /* private mode or storage blocked: nothing counted */
    }
  }, [path]);
  return null;
}
