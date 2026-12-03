"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { translatePathOk } from "@/lib/site-translate";

/** New plan (switch siteTranslateOn, Off; a paid service): loads Weglot's language button on public pages only. */
export default function TranslateLoader({ code }: { code: string }) {
  const path = usePathname() ?? "";
  const ok = translatePathOk(path);
  useEffect(() => {
    if (!ok || document.querySelector("script[data-weglot]")) return;
    const s = document.createElement("script");
    s.src = "https://cdn.weglot.com/weglot.min.js";
    s.async = true;
    s.dataset.weglot = "1";
    s.onload = () => (window as unknown as { Weglot?: { initialize: (o: { api_key: string }) => void } }).Weglot?.initialize({ api_key: code });
    document.head.appendChild(s);
  }, [ok, code]);
  return null;
}
