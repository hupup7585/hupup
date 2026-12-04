import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* New plan A513 / A539 (Dec 3, 2026): our own short links with a click count, and tracking links with a square
   barcode for flyers. Free; Owner only; both Off by default. The public /l/ route only sends visitors to saved links. */
const h = vi.hoisted(() => ({ st: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.st }) };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { config } from "@/lib/config";
import * as L from "@/lib/links";

const SITE = config.siteUrl();
const owner = { userId: 1, role: "owner" };
const ON = { shortLinksOn: true, trackingLinksOn: true, shortLinkHosts: "facebook.com" };

describe("A513 A539 links", () => {
  it("both are Off by default", () => {
    const d = SETTING_DEFAULTS as unknown as Record<string, unknown>;
    expect(d.shortLinksOn).toBe(false);
    expect(d.trackingLinksOn).toBe(false);
    expect(d.shortLinkHosts).toBe("");
  });

  it("only our own website or an approved website can be a target", () => {
    expect(L.checkTarget(`${SITE}/rentals`, {}, SITE)).toBe(`${SITE}/rentals`);
    expect(() => L.checkTarget("https://evil.example.com/", {}, SITE)).toThrow(/own website/);
    expect(L.checkTarget("https://www.facebook.com/hupup", ON, SITE)).toBe("https://www.facebook.com/hupup");
    expect(() => L.checkTarget("javascript:alert(1)", ON, SITE)).toThrow();
    expect(() => L.checkTarget("http://facebook.com/x", ON, SITE)).toThrow(/https/);
    expect(() => L.checkTarget("https://user:pw@facebook.com/", ON, SITE)).toThrow();
    expect(() => L.checkTarget("https://facebook.com.evil.example/", ON, SITE)).toThrow();
  });

  it("makes a short link (Owner only), sends visitors on and counts clicks; nothing while Off or for an unknown code", async () => {
    await expect(L.makeShortLink(`${SITE}/`, "x", ON, SITE, { userId: 2, role: "secretary" })).rejects.toThrow(/Only the Owner/);
    const r = await L.makeShortLink(`${SITE}/rentals?x=1`, "Spring flyer", ON, SITE, owner, "abcd12");
    await expect(L.makeShortLink(`${SITE}/`, "dup", ON, SITE, owner, "abcd12")).rejects.toThrow(/taken/);
    expect(await L.openShortLink(r.code, ON, SITE)).toBe(`${SITE}/rentals?x=1`);
    expect(await L.openShortLink(r.code, ON, SITE)).toBe(`${SITE}/rentals?x=1`);
    expect(await L.openShortLink(r.code, {}, SITE)).toBeNull();
    expect(await L.openShortLink("zzzz99", ON, SITE)).toBeNull();
    expect(await L.openShortLink("../etc", ON, SITE)).toBeNull();
    const [row] = await db.select().from(schema.staffEntries).where(eq(schema.staffEntries.id, r.id));
    expect(row.data.clicks).toBe(2);
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "links.short_made"))).length).toBe(1);
    // a website taken off the approved list no longer receives visitors
    const fb = await L.makeShortLink("https://facebook.com/hupup", "", ON, SITE, owner);
    expect(await L.openShortLink(fb.code, { shortLinksOn: true }, SITE)).toBeNull();
  });

  it("the public route redirects only saved links, and only while On", async () => {
    const { GET } = await import("../src/app/l/[code]/route");
    const r = await L.makeShortLink(`${SITE}/faq`, "", ON, SITE, owner);
    const call = (code: string) => GET(new Request(`${SITE}/l/${code}`), { params: Promise.resolve({ code }) });
    h.st = {};
    expect((await call(r.code)).status).toBe(404);
    h.st = ON;
    const res = await call(r.code);
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(`${SITE}/faq`);
    expect((await call("nothere1")).status).toBe(404);
    h.st = {};
  });

  it("A539 tracking link with campaign tags and a square barcode, and a short link when asked", async () => {
    expect(L.trackingUrl(`${SITE}/`, { source: "Flyer", medium: "print", campaign: "Spring 2027" })).toBe(`${SITE}/?utm_source=flyer&utm_medium=print&utm_campaign=spring_2027`);
    expect(() => L.trackingUrl(`${SITE}/`, { source: "", medium: "print", campaign: "x" })).toThrow();
    // Admin (Dec 4, 2026): the optional version tag (utm_content); empty adds nothing, a bad one is refused
    expect(L.trackingUrl(`${SITE}/`, { source: "Flyer", medium: "print", campaign: "Spring 2027", content: "Red Flyer" })).toBe(`${SITE}/?utm_source=flyer&utm_medium=print&utm_campaign=spring_2027&utm_content=red_flyer`);
    expect(L.trackingUrl(`${SITE}/`, { source: "Flyer", medium: "print", campaign: "x", content: "  " })).toBe(`${SITE}/?utm_source=flyer&utm_medium=print&utm_campaign=x`);
    expect(() => L.trackingUrl(`${SITE}/`, { source: "Flyer", medium: "print", campaign: "x", content: "a/b" })).toThrow();
    expect(await L.squareBarcodeSvg(`${SITE}/`)).toMatch(/^<svg/);
    await expect(L.makeTrackingLink({ page: "https://facebook.com/x", source: "a", medium: "b", campaign: "c" }, ON, SITE, owner)).rejects.toThrow(/own website/);
    const t = await L.makeTrackingLink({ page: `${SITE}/rentals`, source: "flyer", medium: "print", campaign: "spring", short: true }, ON, SITE, owner);
    expect(t.href).toContain("utm_campaign=spring");
    expect(t.short).toBeTruthy();
    expect(await L.openShortLink(t.short!, ON, SITE)).toBe(t.href);
    const noShort = await L.makeTrackingLink({ page: `${SITE}/`, source: "a", medium: "b", campaign: "c", short: true }, { trackingLinksOn: true }, SITE, owner);
    expect(noShort.short).toBeNull();
    expect((await L.trackingLinks()).length).toBe(2);
  });

  it("the page and actions are the Owner's and check the switches", () => {
    const page = readFileSync("src/app/admin/(app)/links/page.tsx", "utf8");
    const act = readFileSync("src/app/admin/(app)/links/actions.ts", "utf8");
    expect(page).toContain('requireOwner("/admin/links")');
    expect(page).toContain("notFound()");
    expect(act).toContain('requireOwner("/admin/links")');
    expect(act).toContain('"shortLinksOn"');
    expect(act).toContain('"trackingLinksOn"');
  });
});
