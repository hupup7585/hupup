"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * A610 (register proof pass, Dec 3, 2026): autosave for long Admin forms, behind adminAutosaveOn (Off). In a form
 * marked data-autosave="<name>", every typed textarea and text box is kept in this browser while typing (never
 * passwords, codes, card or hidden fields) and put back after a reload or a lost connection; sending the form clears
 * it. Kept only on this device, for 7 days.
 */
const PREFIX = "hupup-autosave:";
const WEEK = 7 * 86400_000;
const keep = (el: Element): el is HTMLInputElement | HTMLTextAreaElement =>
  (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && ["text", "email", "search", "url", ""].includes(el.type))) && Boolean(el.name) && !/pass|code|card|pin|otp/i.test(el.name);

export default function FormAutosave() {
  // audit (Dec 3, 2026): the Admin layout stays mounted while moving between pages, so restore again on each page
  const pathname = usePathname();
  useEffect(() => {
    const keyOf = (f: HTMLFormElement) => `${PREFIX}${location.pathname}:${f.dataset.autosave}`;
    const read = (k: string): { at: number; v: Record<string, string> } | null => {
      try {
        const x = JSON.parse(localStorage.getItem(k) ?? "null");
        return x && Date.now() - x.at < WEEK ? x : null;
      } catch {
        return null;
      }
    };
    for (const f of document.querySelectorAll<HTMLFormElement>("form[data-autosave]")) {
      const saved = read(keyOf(f));
      if (!saved) continue;
      for (const el of Array.from(f.elements)) if (keep(el) && !el.value && saved.v[el.name]) el.value = saved.v[el.name];
    }
    const onInput = (e: Event) => {
      const f = (e.target as Element | null)?.closest?.("form[data-autosave]") as HTMLFormElement | null;
      if (!f) return;
      const v: Record<string, string> = {};
      for (const el of Array.from(f.elements)) if (keep(el) && el.value) v[el.name] = el.value.slice(0, 20000);
      try {
        localStorage.setItem(keyOf(f), JSON.stringify({ at: Date.now(), v }));
      } catch {
        /* storage full or blocked: nothing is kept */
      }
    };
    const onSubmit = (e: Event) => {
      const f = e.target as HTMLFormElement;
      if (f?.dataset?.autosave) try { localStorage.removeItem(keyOf(f)); } catch { /* blocked */ }
    };
    document.addEventListener("input", onInput);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      document.removeEventListener("input", onInput);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, [pathname]);
  return null;
}
