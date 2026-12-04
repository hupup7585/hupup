"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

/**
 * New plan (switch siteAnalyticsOn, Off; live site only): the cookie notice. Google or Meta load only after Accept;
 * the choice is remembered on this phone or computer. Never on Admin or a customer's private links.
 */
type Props = { words: { text: string; accept: string; decline: string }; ga4: string | null; ads: string | null; pixel: string | null; clarity?: string | null; choices?: string | null };
const KEY = "hu-cookies";

/* audit Dec 4: once per page load, so moving between pages (or back from a private link) never adds the codes twice */
let loaded = false;
function load(p: Omit<Props, "words">) {
  if (loaded) return;
  loaded = true;
  const w = window as unknown as Record<string, unknown> & { dataLayer?: unknown[] };
  const add = (src: string) => {
    const s = document.createElement("script");
    s.async = true;
    s.src = src;
    document.head.appendChild(s);
  };
  const tag = p.ga4 ?? p.ads;
  if (tag) {
    add(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tag)}`);
    w.dataLayer = w.dataLayer || [];
    // eslint-disable-next-line prefer-rest-params
    const gtag = function () { (w.dataLayer as unknown[]).push(arguments); } as (...a: unknown[]) => void;
    gtag("js", new Date());
    if (p.ga4) gtag("config", p.ga4);
    if (p.ads) gtag("config", p.ads);
  }
  if (p.pixel) {
    const f = function (...a: unknown[]) { ((f as unknown as { q: unknown[] }).q ||= []).push(a); };
    w.fbq = f;
    add("https://connect.facebook.net/en_US/fbevents.js");
    f("init", p.pixel);
    f("track", "PageView");
  }
  if (p.clarity) {
    // Microsoft Clarity (free heat maps; switch siteAnalyticsOn and the Owner's code): its standard loader, after Accept only
    const c = function (...a: unknown[]) { ((c as unknown as { q: unknown[] }).q ||= []).push(a); };
    w.clarity = w.clarity || c;
    add(`https://www.clarity.ms/tag/${encodeURIComponent(p.clarity)}`);
  }
}

export default function CookieConsent({ words, ga4, ads, pixel, clarity = null, choices = null }: Props) {
  const path = usePathname() ?? "";
  const ok = !/^\/(admin|pay|paid|invoice|unsubscribe)(\/|$)/.test(path);
  const [choice, setChoice] = useState<string | null>("unknown");
  useEffect(() => {
    let c: string | null = null;
    try {
      c = localStorage.getItem(KEY);
    } catch {}
    setChoice(c);
    if (c === "yes" && ok) load({ ga4, ads, pixel, clarity });
  }, [ok, ga4, ads, pixel, clarity]);
  if (!ok || choice === "unknown") return null;
  const pick = (c: "yes" | "no") => {
    try {
      localStorage.setItem(KEY, c);
    } catch {}
    // audit Dec 4: declining after an earlier Accept reloads the page, so the codes already loaded are gone
    if (c === "no" && loaded) {
      window.location.reload();
      return;
    }
    setChoice(c);
    if (c === "yes") load({ ga4, ads, pixel, clarity });
  };
  if (choice !== null) {
    // audit Dec 4 (siteCookieChoicesLabel, empty = none): a link under the footer to see the notice again
    if (!choices) return null;
    return (
      <div className="bg-hu-deep pb-4 text-center" data-cookie-choices>
        <button type="button" onClick={() => setChoice(null)} className="text-sm text-white/80 underline underline-offset-4 hover:text-white">{choices}</button>
      </div>
    );
  }
  return (
    <div role="region" aria-label="Cookies" data-cookie-notice className="fixed inset-x-0 bottom-0 z-50 border-t-2 border-hu-deep bg-white px-4 py-4 text-hu-deep shadow-2xl">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-3">
        <p className="grow">{words.text}</p>
        <button type="button" onClick={() => pick("no")} className="rounded-full border-2 border-hu-deep px-5 py-2 font-bold">{words.decline}</button>
        <button type="button" onClick={() => pick("yes")} className="rounded-full bg-hu-deep px-5 py-2 font-bold text-white">{words.accept}</button>
      </div>
    </div>
  );
}
