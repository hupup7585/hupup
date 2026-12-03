import { describe, expect, it, vi } from "vitest";

/* New plan (Dec 3, 2026): the new pages' titles come from their words; each is unique and never another page's. */
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown> }));
vi.mock("@/lib/settings", async (orig) => ({ ...(await orig<typeof import("@/lib/settings")>()), getSettings: async () => h.s }));

import { FIXED_PAGE_TITLES, SEO_PAGES, seoFor } from "@/lib/site-seo";
import { inquiryMetadata } from "@/app/contact/InquiryPage";
import { generateMetadata as faqMeta } from "@/app/faq/page";

describe("new pages' titles", () => {
  it("contact, organizations and questions pages: own titles and descriptions, unique, noindex while draft", async () => {
    h.s = { siteFaqOn: true, siteFaq: "Q: a?\nA: b", siteInquiryFormOn: true, siteInquiryOrgFormOn: true }; // forms on (preview, draft words); off = Page Unavailable (long-a-off-page-titles)
    const process_ = { ...process.env };
    process.env.VERCEL_ENV = "preview";
    const metas = [await inquiryMetadata("contact"), await inquiryMetadata("organization"), (await faqMeta()) as { title: string; description: string; robots?: unknown }];
    process.env = process_;
    const titles = metas.map((m) => m.title.toLowerCase());
    expect(new Set(titles).size).toBe(3);
    const others = [...Object.keys(SEO_PAGES).map((k) => seoFor(k as never, {}).title), ...Object.values(FIXED_PAGE_TITLES)].map((t) => t.toLowerCase());
    for (const t of titles) expect(others).not.toContain(t);
    for (const m of metas) {
      expect(m.description).toBeTruthy();
      expect(m.robots).toEqual({ index: false, follow: false });
    }
  });
});
