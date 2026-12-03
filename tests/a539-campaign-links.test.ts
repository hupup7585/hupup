import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* A539 (msg-other, Dec 3, 2026): UTM links, QR codes and short links; switch campaignLinksOn, Off by default. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { addShortLink, isOwnSite, ownPath, qrSvg, resolveShortLink, setShortLinkOff, tag, utmUrl } from "@/lib/campaign-links";

const base = "https://hupupattractions.com";
const by = { userId: 1, name: "Owner" };

describe("A539 campaign links", () => {
  it("is Off by default with a label and an explanation", () => {
    expect(SETTING_DEFAULTS.campaignLinksOn).toBe(false);
    expect(readFileSync("src/lib/config-registry.ts", "utf8")).toContain("campaignLinksOn:");
    expect(readFileSync("src/lib/config-explanations.ts", "utf8")).toContain("campaignLinksOn:");
  });

  it("builds a UTM link to our own page only", () => {
    const r = utmUrl({ path: "/rentals?x=1", source: "Flyer", medium: "Print", campaign: "Purim 2027", content: "" }, base);
    expect(r).toEqual({ url: "https://hupupattractions.com/rentals?x=1&utm_source=flyer&utm_medium=print&utm_campaign=purim-2027" });
    expect(utmUrl({ path: "https://evil.example/x", source: "a", medium: "b", campaign: "c" }, base)).toEqual({ error: "path" });
    expect(utmUrl({ path: "//evil.example", source: "a", medium: "b", campaign: "c" }, base)).toEqual({ error: "path" });
    expect(utmUrl({ path: "/book", source: "", medium: "b", campaign: "c" }, base)).toEqual({ error: "tags" });
    expect(ownPath("/\\evil.example")).toBeNull();
    expect(tag("  Big Sale!! ")).toBe("big-sale");
    expect(isOwnSite("https://evil.example/", base)).toBe(false);
  });

  it("makes a QR code as an SVG on our server", async () => {
    const svg = await qrSvg(`${base}/rentals?utm_source=flyer`);
    expect(svg).toMatch(/^<svg[\s\S]*<\/svg>\s*$/);
  });

  it("short links: Off answers nothing; On goes to the page; codes are unique; turned off stops it", async () => {
    process.env.PUBLIC_SITE_URL = base;
    expect(await addShortLink("purim-flyer", `${base}/rentals?utm_source=flyer`, by)).toEqual({ ok: true });
    expect(await resolveShortLink("purim-flyer")).toBeNull(); // switch Off
    await saveSetting("campaignLinksOn", true);
    expect(await resolveShortLink("purim-flyer")).toBe(`${base}/rentals?utm_source=flyer`);
    expect(await resolveShortLink("PURIM-FLYER")).toBe(`${base}/rentals?utm_source=flyer`);
    expect(await addShortLink("purim-flyer", `${base}/book`, by)).toEqual({ ok: false, error: "taken" });
    expect(await addShortLink("x", `${base}/book`, by)).toEqual({ ok: false, error: "code" });
    expect(await addShortLink("bad code", `${base}/book`, by)).toEqual({ ok: false, error: "code" });
    expect(await addShortLink("evil", "https://evil.example/", by)).toEqual({ ok: false, error: "path" });
    expect(await resolveShortLink("nope")).toBeNull();
    expect(await setShortLinkOff("purim-flyer", true, by)).toBe(true);
    expect(await resolveShortLink("purim-flyer")).toBeNull();
    expect(await setShortLinkOff("purim-flyer", false, by)).toBe(true);
    expect(await resolveShortLink("purim-flyer")).not.toBeNull();
  });

  it("the page and actions are Owner only and check the switch; /go is noindex", () => {
    const page = readFileSync("src/app/admin/(app)/campaigns/links/page.tsx", "utf8");
    expect(page).toContain('requireOwner("/admin/campaigns/links")');
    const actions = readFileSync("src/app/admin/(app)/campaigns/links/actions.ts", "utf8");
    expect(actions.match(/s\.role [!=]== "owner"/g)?.length).toBe(2);
    expect(readFileSync("src/app/go/[code]/route.ts", "utf8")).toContain("noindex");
  });
});
