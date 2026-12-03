import type { Metadata } from "next";

/**
 * WB-43 / WB-44 (website open questions, Dec 2, 2026): the title and Google description of the pages that are never
 * indexed (unsubscribe, pay, the customer invoice). Defaults = today's: the same titles, no description.
 *  - siteInvoiceTitleStyle: "dot" (today: "Your Invoice · Hup Up Attractions"), "bar" ("Your Invoice | Hup Up
 *    Attractions", like every other page) or "number" ("Invoice INV-1001 | Hup Up Attractions", only on a real link).
 *  - siteUnsubscribeDescription, sitePayDescription, siteInvoiceDescription: empty = none (today); drafts need approval.
 * The pages stay noindex whatever is chosen.
 */
export const PAGE_META_DEFAULTS = {
  unsubscribe: { title: "Unsubscribe | Hup Up Attractions", robots: { index: false, follow: false } },
  pay: { title: "Review and Pay | Hup Up Attractions", robots: { index: false } },
  invoice: { title: "Your Invoice · Hup Up Attractions", robots: { index: false, follow: false } },
} as const;
export type MetaPage = keyof typeof PAGE_META_DEFAULTS;

const DESC_KEY: Record<MetaPage, string> = { unsubscribe: "siteUnsubscribeDescription", pay: "sitePayDescription", invoice: "siteInvoiceDescription" };

export function checkPageDescription(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  if (t.length > 160) return "Keep it to 160 characters or fewer.";
  if (/[<>]/.test(t)) return "Plain words only: no < or > signs.";
  if (/\bmiddletown\b/i.test(t)) return "Middletown is served but never shown on the website: please leave it out.";
  return null;
}

export async function pageMeta(page: MetaPage, opts: { invoiceNumber?: string | null } = {}): Promise<Metadata> {
  const base = PAGE_META_DEFAULTS[page];
  let s: Record<string, unknown> = {};
  try {
    s = (await (await import("@/lib/settings")).getSettings()) as Record<string, unknown>;
  } catch {
    s = {};
  }
  const d = String(s[DESC_KEY[page]] ?? "").trim();
  let title: string = base.title;
  if (page === "invoice") {
    const style = String(s.siteInvoiceTitleStyle ?? "dot");
    if (style === "bar") title = "Your Invoice | Hup Up Attractions";
    else if (style === "number" && opts.invoiceNumber) title = `Invoice ${opts.invoiceNumber} | Hup Up Attractions`;
    else if (style === "number") title = "Your Invoice | Hup Up Attractions";
  }
  return { title, robots: base.robots, description: d && !checkPageDescription(d) ? d : null };
}
