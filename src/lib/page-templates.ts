import { SITE_PAGES_MAX, checkSitePages, sitePages } from "@/lib/site-pages";

/**
 * New plan P1-18 (Website-First p3 3.1; Dec 3, 2026): starting layouts for a new Owner page. Picking one in Admin >
 * All settings > Website: pages (Your Pages) saves a DRAFT of the pages list with the new page added at the end,
 * switched off and out of the menu. It publishes like any other change (the Owner approves the exact words), and the
 * page shows only after he writes his words and turns it on. The words in a template are placeholders to replace.
 */
export const PAGE_TEMPLATES = {
  text: {
    label: "Text Page",
    body: "Write the opening words of the page here.\n\n## A Heading\n\nWrite more here.\n\n[Button: Call Us | call]",
  },
  faq: {
    label: "Questions Page",
    body: "Write a short opening line here.\n\nQ: Write the first question here?\nA: Write its answer here.\n\nQ: Write the second question here?\nA: Write its answer here.\n\n[Button: Call Us | call]",
  },
  picture: {
    label: "Picture Page",
    body: "Write the opening words of the page here.\n\n[Picture: https://www.example.com/your-picture.jpg | Write what the picture shows]\n\nWrite more here.\n\n[Button: Call Us | call]",
  },
} as const;
export type PageTemplate = keyof typeof PAGE_TEMPLATES;

/**
 * Long list A audit (Dec 3, 2026): a page still holding a template's placeholder words or its placeholder title cannot
 * be saved switched on (Admin's save check only; pages already saved keep showing as they are).
 */
const PLACEHOLDER = /\bWrite (the|a|more|its|what)\b[^\n]*?\bhere\b|\bWrite what the picture shows\b|www\.example\.com\/your-picture/i;
const PLACEHOLDER_TITLE = /^New (Text|Questions|Picture) Page \d+$/i;
export function placeholderPageOn(v: string): string | null {
  for (const b of String(v ?? "").replace(/\r/g, "").split(/\n\s*---\s*\n/)) {
    const [first = "", ...rest] = b.trim().split("\n");
    const [, title = "", state = ""] = first.split("|").map((x) => x.trim());
    if (state.toLowerCase() !== "on") continue;
    if (PLACEHOLDER_TITLE.test(title) || PLACEHOLDER.test(rest.join("\n"))) return `"${title}": replace the starting words (Write ... here, the example picture, the New ... Page title) with your own before turning the page on.`;
  }
  return null;
}

/** The pages list with a new page from the template added at the end (off, no menu), or null when it cannot be added. */
export function withTemplatePage(current: string, t: PageTemplate): string | null {
  const now = String(current ?? "").trim();
  if (now && checkSitePages(now) !== null) return null;
  const pages = sitePages(now);
  if (pages.length >= SITE_PAGES_MAX) return null;
  const used = new Set(pages.map((p) => p.slug));
  const titles = new Set(pages.map((p) => p.title.toLowerCase()));
  let n = 1;
  while (used.has(`new-page-${n}`) || titles.has(`new ${PAGE_TEMPLATES[t].label.toLowerCase()} ${n}`)) n++;
  const block = `new-page-${n} | New ${PAGE_TEMPLATES[t].label} ${n} | off | no menu\n${PAGE_TEMPLATES[t].body}`;
  const next = now ? `${now}\n---\n${block}` : block;
  return checkSitePages(next) === null ? next : null;
}
