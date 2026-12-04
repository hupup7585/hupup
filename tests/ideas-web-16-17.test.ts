import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { auditHtml, auditOn, duplicateTitles, runAudit, slowMs, AUDIT_PATHS } from "@/lib/site-audit";

/* Abraham's ideas list (Dec 4, 2026), Website #16 accessibility check and #17 speed and SEO audit. Switch siteAuditOn,
   Off. Owner only, read only, free. No network here: a fake site. */
const GOOD = `<!doctype html><html lang="en"><head><title>Bounce House Rentals · Hup Up Attractions</title>
<meta name="description" content="Bounce house and party rentals in Orange County NY, delivered and set up by our friendly team."></head>
<body><h1>Rentals</h1><h2>Castles</h2><img src="/a.jpg" alt="Castle"><img src="/d.svg" alt="" aria-hidden="true">
<label>Name<input name="name"></label><label for="p">Phone</label><input id="p" name="phone"><input type="hidden" name="x">
<a href="/faq">FAQ</a><button aria-label="Open menu"><svg></svg></button></body></html>`;
const opts = { ms: 400, live: true, slowMs: 1500 };

describe("ideas list: #16 #17 website check", () => {
  it("Off by default; the page and link need the switch; Owner only", () => {
    expect(SETTING_DEFAULTS.siteAuditOn).toBe(false);
    expect(auditOn({})).toBe(false);
    expect(slowMs({})).toBe(1500);
    expect(slowMs({ siteAuditSlowMs: "50" })).toBe(1500);
    expect(slowMs({ siteAuditSlowMs: "2500" })).toBe(2500);
    const page = readFileSync("src/app/admin/(app)/website/site-check/page.tsx", "utf8");
    expect(page).toContain('requireOwner("/admin/website/site-check")');
    expect(page).toContain('if (!A.auditOn(s)) redirect("/admin/website")');
    expect(readFileSync("src/app/admin/(app)/website/page.tsx", "utf8")).toContain("{siteCheckOn && (");
    expect(AUDIT_PATHS).not.toContain("/order-status"); // never loads customer lookups
  });

  it("a good page has no issues", () => {
    expect(auditHtml(GOOD, opts).issues).toEqual([]);
  });

  it("#16 finds missing alt text, labels, link names, language, skipped headings and ALL-CAPS styling", () => {
    const bad = `<html><head><title>x</title></head><body><h1>A</h1><h3>B</h3><img src="/b.jpg"><input name="email"><a href="/x"></a><button></button><p class="uppercase">Hi</p></body></html>`;
    const t = auditHtml(bad, opts).issues.filter((i) => i.kind === "a11y").map((i) => i.text);
    expect(t).toEqual(expect.arrayContaining([
      "The page language is not set.",
      "An image with no alt text (/b.jpg).",
      "A form field with no label (email).",
      "A link with no name (/x).",
      "A button with no name.",
      "A heading level is skipped (H1 then H3).",
      "Capital-letters styling is used (the capitals style guide says none).",
    ]));
  });

  it("#17 finds title, description, H1, indexing, Middletown, speed and size problems", () => {
    const html = `<html lang="en"><head><title>Hi</title></head><body><h1>A</h1><h1>B</h1><p>We serve Middletown</p>${"x".repeat(700 * 1024)}</body></html>`;
    const r = auditHtml(html, { ms: 2600, live: false, slowMs: 1500 });
    expect(r.issues.map((i) => i.text)).toEqual(expect.arrayContaining([
      "The title is 2 characters (10 to 65 reads best in Google).",
      "No meta description.",
      "2 H1 headings (exactly one is best).",
      "A preview page that search engines may index (previews must be noindex).",
      "Middletown is shown on the page.",
      "Loaded in 2.6 seconds (over 1.5).",
    ]));
    expect(r.issues.some((i) => i.kind === "speed" && /KB/.test(i.text))).toBe(true);
    expect(auditHtml(GOOD.replace("<head>", '<head><meta name="robots" content="noindex">'), { ...opts, live: false }).issues).toEqual([]);
  });

  it("runs over the pages: an Off page is skipped, a shared title is listed, a page that fails to load says so", async () => {
    const fetcher = (async (url: string) => {
      const p = new URL(url).pathname;
      if (p === "/faq") return new Response("not found", { status: 404 });
      if (p === "/terms") throw new Error("down");
      return new Response(p === "/" || p === "/rentals" ? GOOD : GOOD.replace("Bounce House Rentals", `Page ${p}`), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await runAudit("https://preview.example", {}, { fetcher, live: true, paths: ["/", "/rentals", "/faq", "/terms", "/contact"] });
    expect(r.map((p) => [p.path, p.status])).toEqual([["/", 200], ["/rentals", 200], ["/faq", 404], ["/terms", 0], ["/contact", 200]]);
    expect(r[0].issues.map((i) => i.text)).toEqual(["The same title as another page."]);
    expect(r[2].issues).toEqual([]);
    expect(r[3].issues[0].text).toBe("Could not load the page.");
    expect(r[4].issues).toEqual([]);
    expect(duplicateTitles(r)).toEqual(["Bounce House Rentals · Hup Up Attractions"]);
  });
});
