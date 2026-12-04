import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Coverage A493 (visits per lead): switch siteLeadPagesOn, Off; the tab's session memory only; staff notes only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const settings: Record<string, unknown> = {};
vi.mock("@/lib/settings", async (orig) => ({ ...(await orig<object>()), getSettings: async () => settings }));

import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { leadPagesOn, pagesNote, pagesSeen } from "@/lib/lead-pages";
import { saveLeadPages } from "@/lib/lead-pages-save";

describe("A493 pages seen before an inquiry", () => {
  it("Off by default; checks the count", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteLeadPagesOn).toBe(false);
    expect(leadPagesOn({})).toBe(false);
    expect([pagesSeen("4"), pagesSeen("0"), pagesSeen("501"), pagesSeen("x"), pagesSeen(null), pagesSeen("1e2")]).toEqual([4, null, null, null, null, null]);
  });
  it("adds the note to staff notes only while on, never to the customer's message", async () => {
    const [q] = await db.insert(schema.websiteInquiries).values({ kind: "contact", name: "A", phone: "+18455550101", message: "Hi" }).returning();
    expect(await saveLeadPages(q.id, "5")).toBe(false);
    settings.siteLeadPagesOn = true;
    expect(await saveLeadPages(q.id, "bad")).toBe(false);
    expect(await saveLeadPages(q.id, "5")).toBe(true);
    const [r] = await db.select().from(schema.websiteInquiries).where(eq(schema.websiteInquiries.id, q.id));
    expect(r.staffNotes).toBe(pagesNote(5));
    expect(r.message).toBe("Hi");
  });
  it("the counter uses session memory only, no cookie, never on private pages; the form field only while on", () => {
    const c = readFileSync("src/components/site/LeadPagesCounter.tsx", "utf8");
    expect(c).toContain("sessionStorage");
    expect(c).not.toMatch(/localStorage|document\.cookie|fetch\(/);
    expect(c).toMatch(/admin\|pay\|paid\|invoice\|unsubscribe/);
    expect(readFileSync("src/app/contact/InquiryForm.tsx", "utf8")).toContain("{pagesOn && <LeadPagesField />}");
    expect(readFileSync("src/app/layout.tsx", "utf8")).toContain("{leadPages && <LeadPagesCounter />}");
  });
});

/* Abraham's open question (Dec 4): the Privacy Policy line, built around it: Off with the count, draft on previews,
   the Owner's own line only on the live site. The count works either way. */
describe("A493 Privacy Policy line", () => {
  it("only while the count is on; draft on previews; live site needs the Owner's line; checked", async () => {
    const { DRAFT_PRIVACY_LINE, checkPrivacyLine, leadPagesPrivacyLine } = await import("@/lib/lead-pages");
    const prod = { VERCEL_ENV: "production" };
    const preview = { VERCEL_ENV: "preview" };
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteLeadPagesPrivacyLine).toBe("");
    expect(leadPagesPrivacyLine({}, preview)).toBeNull();
    expect(leadPagesPrivacyLine({ siteLeadPagesOn: true }, preview)).toBe(DRAFT_PRIVACY_LINE);
    expect(leadPagesPrivacyLine({ siteLeadPagesOn: true }, prod)).toBeNull();
    expect(leadPagesPrivacyLine({ siteLeadPagesOn: true, siteLeadPagesPrivacyLine: " My line. " }, prod)).toBe("My line.");
    expect(leadPagesPrivacyLine({ siteLeadPagesOn: false, siteLeadPagesPrivacyLine: "My line." }, prod)).toBeNull();
    expect(checkPrivacyLine("")).toBeNull();
    expect(checkPrivacyLine("a <b>")).toMatch(/plain words/);
    expect(checkPrivacyLine("x".repeat(401))).toMatch(/400/);
  });
  it("the Privacy page shows the line only while it may show", async () => {
    const { renderToReadableStream } = await import("react-dom/server.edge");
    const env = process.env.VERCEL_ENV;
    Object.assign(settings, { ...(SETTING_DEFAULTS as Record<string, unknown>), ...settings }); // the page reads every setting
    const html = async () => {
      const stream = await renderToReadableStream(await (await import("@/app/privacy/page")).default());
      await stream.allReady;
      return new Response(stream).text();
    };
    process.env.VERCEL_ENV = "preview";
    settings.siteLeadPagesOn = false;
    expect(await html()).not.toContain("data-lead-pages-privacy");
    settings.siteLeadPagesOn = true;
    expect(await html()).toContain("data-lead-pages-privacy");
    process.env.VERCEL_ENV = "production";
    settings.siteLeadPagesPrivacyLine = "";
    expect(await html()).not.toContain("data-lead-pages-privacy");
    settings.siteLeadPagesPrivacyLine = "Our own line.";
    expect(await html()).toContain("Our own line.");
    // the analytics line (open question, Dec 4) follows the same rule, from its own switch
    expect(await html()).not.toContain("data-analytics-privacy");
    settings.siteAnalyticsOn = true;
    settings.siteAnalyticsPrivacyLine = "Our analytics line.";
    expect(await html()).toContain("Our analytics line.");
    settings.siteAnalyticsOn = false;
    process.env.VERCEL_ENV = env;
    settings.siteLeadPagesOn = false;
  });
});
