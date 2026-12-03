import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* New plan, future phase as switches (Abraham, Dec 3, 2026, 1:39 PM): UTM tracking, website funnel, lead scoring.
   Admin-only, all Off by default. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { leadScore, leadSource, pageWithUtm, utmFrom, websiteFunnel } from "@/lib/lead-insights";

const base = { kind: "contact", eventDate: null, attendance: null, email: null, interest: null, town: null, address: null, location: null, message: null, duplicateOf: null };

describe("UTM tracking", () => {
  it("Off by default: the form's page only", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.siteUtmOn, d.siteFunnelOn, d.siteLeadScoreOn]).toEqual([false, false, false]);
    expect(pageWithUtm("/contact", "https://hupupattractions.com/contact?utm_source=flyer", {})).toBe("/contact");
  });
  it("On: only the three codes are kept, cleaned and short", () => {
    expect(pageWithUtm("/contact", "https://hupupattractions.com/contact?utm_source=flyer&utm_medium=print&utm_campaign=summer&fbclid=XYZ&name=Bob", { siteUtmOn: true })).toBe("/contact?utm_source=flyer&utm_medium=print&utm_campaign=summer");
    expect(pageWithUtm("/contact", "https://hupupattractions.com/contact", { siteUtmOn: true })).toBe("/contact");
    expect(utmFrom("/contact?utm_source=<script>ad")).toEqual({ source: "scriptad" });
    expect(leadSource("/contact?utm_source=google")).toBe("google");
    expect(leadSource("/contact")).toBe("Website (no campaign)");
    expect(readFileSync("src/app/contact/actions.ts", "utf8")).toContain('pageWithUtm(kind === "organization"');
  });
});

describe("lead score", () => {
  it("event soon, organization, many people, details: Hot; nothing: Cool; a repeat scores lower", () => {
    const hot = leadScore({ ...base, kind: "organization", eventDate: "2026-12-20", attendance: 200, interest: "Bounce house", location: "School", email: "a@b.co", message: "We need it for our school fair please" }, "2026-12-03");
    expect(hot.label).toBe("Hot");
    expect(hot.score).toBe(100);
    expect(leadScore(base, "2026-12-03")).toMatchObject({ score: 0, label: "Cool" });
    const warm = leadScore({ ...base, eventDate: "2027-02-01", interest: "Slide", town: "Monroe" }, "2026-12-03");
    expect(warm).toMatchObject({ score: 40, label: "Warm" });
    expect(leadScore({ ...base, eventDate: "2027-02-01", interest: "Slide", town: "Monroe", duplicateOf: 4 }, "2026-12-03").score).toBe(25);
    expect(leadScore({ ...base, eventDate: "2026-01-01" }, "2026-12-03").score).toBe(0); // a past date adds nothing
  });
});

describe("website funnel", () => {
  it("inquiries, orders made and sources; visits only while the counter is on", async () => {
    const now = new Date("2026-12-03T17:00:00Z");
    const row = (o: Record<string, unknown>) => ({ kind: "contact", name: "A", phone: "+18455550100", consentWords: "", history: [], createdAt: new Date("2026-12-01T12:00:00Z"), updatedAt: new Date("2026-12-01T12:00:00Z"), ...o });
    const [first] = await db.insert(schema.websiteInquiries).values(row({ sourcePage: "/contact?utm_source=flyer", status: "converted" }) as never).returning();
    await db.insert(schema.websiteInquiries).values([row({ sourcePage: "/contact" }), row({ sourcePage: "/contact?utm_source=flyer", duplicateOf: first.id }), row({ sourcePage: "/contact", createdAt: new Date("2026-10-01T12:00:00Z") })] as never);
    const f = await websiteFunnel(30, now);
    expect(f).toMatchObject({ views: null, inquiries: 2, converted: 1 });
    expect(f.bySource).toEqual([["flyer", 1], ["Website (no campaign)", 1]]);
    await saveSetting("siteVisitsOn" as never, true as never);
    expect((await websiteFunnel(30, now)).views).toBe(0);
  });
  it("Admin page shows them only while switched on (staff only page)", () => {
    const p = readFileSync("src/app/admin/(app)/inquiries/page.tsx", "utf8");
    expect(p).toContain("li.funnelOn(s) ? await li.websiteFunnel(30) : null");
    expect(p).toContain("const scoring = li.leadScoreOn(s)");
    expect(p).toContain('requireStaff(["owner", "secretary"])');
  });
});
