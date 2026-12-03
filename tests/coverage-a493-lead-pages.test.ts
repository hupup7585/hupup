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
