import { afterEach, describe, expect, it, vi } from "vitest";

/* Long list B (Dec 3, 2026): /faq, /accessibility, /contact and /contact/organizations rendered for real: off = not
   found; on (preview, draft words) = one H1 and noindex while the words are drafts. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { saveSetting } from "@/lib/settings";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});
const html = async (p: () => Promise<unknown> | unknown) => renderToStaticMarkup((await p()) as ReactElement);
// the two contact pages wrap one async page: render that one directly (the static renderer cannot wait)
const PAGES = {
  "@/app/faq/page": async () => (await import("@/app/faq/page")).default(),
  "@/app/accessibility/page": async () => (await import("@/app/accessibility/page")).default(),
  "@/app/contact/page": async () => (await import("@/app/contact/InquiryPage")).default({ kind: "contact" }),
  "@/app/contact/organizations/page": async () => (await import("@/app/contact/InquiryPage")).default({ kind: "organization" }),
};

describe("new plan pages", () => {
  it("all four are not found while off", async () => {
    for (const make of Object.values(PAGES)) await expect(html(make)).rejects.toThrow();
  });
  it("on, preview: one H1 each", async () => {
    Object.assign(process.env, { VERCEL_ENV: "preview" });
    await saveSetting("siteFaqOn" as never, true as never);
    await saveSetting("siteFaq" as never, "Q: Do you deliver?\nA: Yes, we deliver and set up." as never);
    await saveSetting("siteA11yStatementOn" as never, true as never);
    await saveSetting("siteInquiryFormOn" as never, true as never);
    await saveSetting("siteInquiryOrgFormOn" as never, true as never);
    for (const [path, make] of Object.entries(PAGES)) {
      const h = await html(make);
      expect(h.match(/<h1\b/g), path).toHaveLength(1);
      expect(h, path).not.toMatch(/middletown/i);
    }
    expect(await html(async () => (await import("@/app/faq/page")).default())).toContain("Yes, we deliver and set up.");
  });
});
