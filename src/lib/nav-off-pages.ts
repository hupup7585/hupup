/**
 * The menu without links to website pages that are switched off (website audit, Dec 3, 2026): the Owner can add a
 * link such as "Questions | /faq" in Admin > Website > Menu links, but while the questions page is off (or its words
 * are not approved on the live site) that link would open "This page is temporarily unavailable". Such a link is
 * left out of the menu until the page shows, and comes back by itself when it does. Every other link stays as it is.
 *
 * Checked: /faq, /accessibility, /contact, /contact/organizations and the Owner's own pages (/p/...).
 */
export type PageShown = (path: string) => boolean | null; // null = not a page this check knows: keep the link

const pathOf = (href: string) => (href.startsWith("/") && !href.startsWith("//") ? href.split(/[?#]/)[0].replace(/\/+$/, "") || "/" : null);

export function navWithoutOffPages(nav: readonly (readonly [string, string])[], shown: PageShown): [string, string][] {
  return nav
    .filter(([, h]) => {
      const p = pathOf(h);
      if (!p || p === "/") return true;
      return shown(p) !== false;
    })
    .map(([l, h]) => [l, h]);
}

/** Which of those pages show now, from the saved settings (same checks as the pages themselves). */
export async function pageShownFor(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): Promise<PageShown> {
  const { faqPage } = await import("@/lib/faq");
  const { a11yStatementPage } = await import("@/lib/a11y-statement");
  const { inquiryFormOn } = await import("@/lib/inquiries");
  const { sitePages } = await import("@/lib/site-pages");
  const { pageShownNow } = await import("@/lib/page-schedule");
  const faq = Boolean(faqPage(s, env));
  const a11y = Boolean(a11yStatementPage(s, env));
  const contact = inquiryFormOn("contact", s, env);
  const org = inquiryFormOn("organization", s, env);
  const { pageFinalMove } = await import("@/lib/page-seo");
  const blog = Boolean(await (await import("@/lib/site-blog")).blogPage(s, env));
  const pastEvents = Boolean((await import("@/lib/site-portfolio")).portfolioPage(s, env)); // coverage A693
  const { collectionsShown, collectionsWithItems } = await import("@/lib/site-groups"); // coverage A194
  // a collection with no public item has no page: its menu link hides (audit Dec 3); the catalog is read only when there are collections
  const collections = new Set((collectionsShown(s).length ? collectionsWithItems(s, await (await import("@/lib/seo-landing")).landingItems()) : []).map((c) => c.slug));
  const own = new Set(sitePages(s.sitePages).filter((p) => p.on && pageShownNow(s, p.slug)).map((p) => p.slug));
  return (path) => {
    if (path === "/faq") return faq;
    if (path === "/accessibility") return a11y;
    if (path === "/blog") return blog;
    if (path === "/past-events") return pastEvents;
    const col = /^\/collections\/([^/]+)$/.exec(path);
    if (col) return collections.has(decodeURIComponent(col[1]));
    if (path === "/contact") return contact;
    if (path === "/contact/organizations") return org;
    const m = /^\/p\/([^/]+)$/.exec(path);
    if (m) {
      const slug = decodeURIComponent(m[1]);
      const to = own.has(slug) ? null : pageFinalMove(s, slug); // a moved page still opens: it goes on to its new address
      return own.has(slug) || Boolean(to && own.has(to));
    }
    return null;
  };
}
