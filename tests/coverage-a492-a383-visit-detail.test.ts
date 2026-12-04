import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Coverage A492 (click tracking) and A383 (page map): switch siteVisitDetailOn, Off; cookie-free; nothing personal. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const settings: Record<string, unknown> = {};
vi.mock("@/lib/settings", async (orig) => ({ ...(await orig<object>()), getSettings: async () => settings }));

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { countedPath, countedTarget, visitDetailOn } from "@/lib/site-visit-detail";
import { countVisitDetail, visitDetailTotals } from "@/lib/site-visits";

describe("A492/A383 visit detail", () => {
  beforeEach(async () => {
    await db.delete(schema.siteVisitDays);
    for (const k of Object.keys(settings)) delete settings[k];
  });
  it("Off by default", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteVisitDetailOn).toBe(false);
    expect(visitDetailOn({})).toBe(false);
  });
  it("counts only our own public pages and where links go, never private pages or queries", () => {
    expect(countedPath("/faq?utm_source=x")).toBe("/faq");
    expect(countedPath("/rentals/castle/")).toBe("/rentals/castle");
    expect(countedPath("/admin/orders")).toBeNull();
    expect(countedPath("/pay/abc")).toBeNull();
    expect(countedPath("//evil.com")).toBeNull();
    expect(countedPath("/a b")).toBeNull();
    expect(countedPath("/" + "x".repeat(90))).toBeNull();
    expect([countedTarget("tel:+18457777585"), countedTarget("sms:+1"), countedTarget("mailto:a@b.c"), countedTarget("https://x.com/a"), countedTarget("#top"), countedTarget("/contact")]).toEqual(["phone", "text", "email", "other website", null, "/contact"]);
  });
  it("saves nothing while off or not live; counts and ranks while on", async () => {
    settings.siteVisitsOn = true;
    expect(await countVisitDetail("page", "/faq", { live: true })).toBe(false); // detail switch off
    settings.siteVisitDetailOn = true;
    expect(await countVisitDetail("page", "/faq", { live: false })).toBe(false);
    expect(await countVisitDetail("page", "/admin", { live: true })).toBe(false);
    for (const p of ["/faq", "/faq", "/"]) expect(await countVisitDetail("page", p, { live: true })).toBe(true);
    expect(await countVisitDetail("click", "tel:+18457777585", { live: true })).toBe(true);
    const t = await visitDetailTotals(30);
    expect(t.pages).toEqual([["/faq", 2], ["/", 1]]);
    expect(t.clicks).toEqual([["phone", 1]]);
    settings.siteVisitsOn = false;
    expect(await countVisitDetail("page", "/faq", { live: true })).toBe(false);
  });
  it("at most 300 different pages a day are counted; known ones keep counting (audit Dec 3)", async () => {
    settings.siteVisitsOn = true;
    settings.siteVisitDetailOn = true;
    const { DETAIL_KINDS_PER_DAY } = await import("@/lib/site-visit-detail");
    const now = new Date("2026-12-03T17:00:00Z");
    await db.insert(schema.siteVisitDays).values(Array.from({ length: DETAIL_KINDS_PER_DAY }, (_, i) => ({ day: "2026-12-03", kind: `page:/p${i}`, count: 1 })));
    expect(await countVisitDetail("page", "/new-one", { live: true, now })).toBe(false);
    expect(await countVisitDetail("page", "/p5", { live: true, now })).toBe(true);
    expect(await countVisitDetail("click", "tel:+1", { live: true, now })).toBe(true); // taps are capped separately
  });
  it("the beacon sends detail only when told; the layout passes the switch; Admin shows it only while on", () => {
    const b = readFileSync("src/components/site/VisitBeacon.tsx", "utf8");
    expect(b).toContain('if (detail) send("page", path)');
    expect(b).not.toMatch(/localStorage|sessionStorage|document\\.cookie/);
    expect(readFileSync("src/app/layout.tsx", "utf8")).toContain("<VisitBeacon detail={visitDetail} />");
    expect(readFileSync("src/app/admin/(app)/VisitsCard.tsx", "utf8")).toContain("{detail && (");
  });
});
