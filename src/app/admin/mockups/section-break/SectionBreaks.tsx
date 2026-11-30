"use client";

import { useEffect } from "react";
import { BREAK_SPOTS } from "./spots";

/**
 * Section-break preview (Abraham, Nov 30, 2026, 12:47 and 12:49 AM ET): item 4 of the logo mock-up (a thin light-blue
 * line with a small logo badge on light blue in the middle) placed into the real home page, in the browser only. The live
 * home page is not changed. `only` = show the break in that one spot (no label); otherwise every possible spot, numbered.
 */

export default function SectionBreaks({ logoSrc, only }: { logoSrc: string; only?: number }) {
  useEffect(() => {
    const root = document.querySelector("[data-sb-root]");
    if (!root || root.querySelector("[data-section-break]")) return;
    const main = root.querySelector("main");
    const own = main ? Array.from(main.children).filter((e) => e.tagName === "SECTION") : [];
    const stay = root.querySelector("section[data-stay-informed]");
    const footers = root.querySelectorAll("footer");
    const blocks = [...own, ...(stay ? [stay] : []), ...(footers.length ? [footers[footers.length - 1]] : [])];
    blocks.slice(1).forEach((el, i) => {
      const n = i + 1;
      if (only && n !== only) return;
      const wrap = document.createElement("div");
      wrap.setAttribute("data-section-break", String(n));
      wrap.className = "bg-white py-10";
      wrap.innerHTML =
        (only ? "" : `<p class="mx-auto mb-3 max-w-6xl px-4 text-sm font-extrabold text-hu-deep sm:px-6"><span class="rounded-full bg-hu-yellow px-3 py-1">Break ${n}: between ${BREAK_SPOTS[i] ?? "these two sections"}</span></p>`) +
        `<div class="mx-auto flex max-w-6xl items-center gap-4 px-4 sm:px-6"><span class="h-1 flex-1 rounded bg-[#8CCBFF]" aria-hidden="true"></span><span class="inline-flex items-center justify-center rounded-2xl bg-[#8CCBFF] px-3 py-1"><img src="${logoSrc}" alt="Hup Up Attractions" class="h-12 w-auto"></span><span class="h-1 flex-1 rounded bg-[#8CCBFF]" aria-hidden="true"></span></div>`;
      el.parentElement!.insertBefore(wrap, el);
    });
  }, [logoSrc, only]);
  return null;
}
