import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { DEFAULT_LOAD_TARGETS, NEVER, ROUTES, isProductionHost, itemPathsFrom, judgeLoad, loadTargetsRule, parseLoadTargets, percentile, planRoutes, refuseTarget, runLoad, summarize } from "@/lib/load-test";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";

/* CR-B141 (Dec 3, 2026): measurable performance targets and a free, read-only load test before launch. */

describe("CR-B141: the load test refuses production", () => {
  it("the live site and its subdomains are refused without the flag; local and previews are fine", () => {
    expect(refuseTarget("https://hupupattractions.com")).toMatch(/--i-know-this-is-production/);
    expect(refuseTarget("https://www.hupupattractions.com/")).toMatch(/live site/);
    expect(refuseTarget("https://HUPUPATTRACTIONS.COM.")).not.toBe("");
    expect(refuseTarget("https://hupupattractions.com", { production: true })).toBe("");
    expect(refuseTarget("http://localhost:3000")).toBe("");
    expect(refuseTarget("https://hupup-git-preview.vercel.app")).toBe("");
    expect(isProductionHost("https://hupupattractions.com.evil.example")).toBe(false);
    expect(refuseTarget("https://shop.example.com", { extraProductionHosts: ["example.com"] })).toMatch(/live site/);
  });
  it("only a plain site address: no path, no other scheme", () => {
    expect(refuseTarget("https://x.vercel.app/api/voice/menu")).not.toBe("");
    expect(refuseTarget("ftp://localhost")).not.toBe("");
    expect(refuseTarget("not a url")).not.toBe("");
  });
  it("the script checks before sending anything", () => {
    const src = readFileSync("scripts/load-test.ts", "utf8");
    expect(src.indexOf("refuseTarget(")).toBeGreaterThan(0);
    expect(src.indexOf("refuseTarget(")).toBeLessThan(src.indexOf("runLoad({"));
    expect(src).toContain("--i-know-this-is-production");
    expect(src).toContain("process.exit(2)");
  });
});

describe("CR-B141: only read-only GET routes", () => {
  it("the route list is the home page, item pages, health and the public catalog", () => {
    expect(ROUTES.map((r) => r.path)).toEqual(["/", "/api/health", "/api/v1/catalog"]);
    const planned = planRoutes(["/rentals/castle-bouncer", "/admin/orders", "/rentals/../api/voice", "/book", "/api/voice/menu"]);
    expect(planned.map((r) => r.path)).toEqual(["/", "/api/health", "/api/v1/catalog", "/rentals/castle-bouncer"]);
    for (const p of ["/api/voice/menu", "/api/sms/inbound", "/api/stripe/webhook", "/api/sola/x", "/api/cron/frequent", "/api/admin/backup", "/pay/1", "/paid", "/book", "/reserve", "/order/5", "/admin", "/api/v1/staff/orders"]) expect(NEVER.test(p), p).toBe(true);
    for (const p of ["/", "/api/health", "/api/v1/catalog", "/rentals/castle-bouncer"]) expect(NEVER.test(p), p).toBe(false);
  });
  it("item pages are read from the home page links only", () => {
    const html = '<a href="/rentals/castle-bouncer">x</a><a href="/rentals/castle-bouncer">again</a><a href="/pay/9">p</a><a href="/rentals/Bad Path">b</a><a href="/rentals/maze-1?x=1">m</a>';
    expect(itemPathsFrom(html)).toEqual(["/rentals/castle-bouncer", "/rentals/maze-1"]);
  });
  it("code check: every request is a GET with no body, nothing writes", () => {
    for (const f of ["src/lib/load-test.ts", "scripts/load-test.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/method:\s*["'](?:POST|PUT|PATCH|DELETE)["']/i);
      expect(src, f).not.toMatch(/\bbody:/);
      expect(src, f).not.toMatch(/@\/lib\/db|from "\.\.\/src\/lib\/(?:db|orders|notify|sms)/);
    }
    const lib = readFileSync("src/lib/load-test.ts", "utf8");
    const calls = [...lib.matchAll(/await f\(([^;]+)\);/g)].map((m) => m[1]);
    expect(calls.length).toBe(2);
    for (const c of calls) expect(c).toMatch(/method: "GET"/);
  });
});

describe("CR-B141: percentile maths and the verdict", () => {
  it("nearest-rank percentiles", () => {
    const v = Array.from({ length: 100 }, (_, i) => i + 1); // 1..100
    expect([percentile(v, 50), percentile(v, 95), percentile(v, 99), percentile(v, 100)]).toEqual([50, 95, 99, 100]);
    expect(percentile([30, 10, 20], 50)).toBe(20);
    expect(percentile([7], 99)).toBe(7);
    expect(percentile([], 95)).toBeNull();
    expect(percentile([5, 1, 4, 2, 3], 0)).toBe(1);
  });
  it("summaries split pages and routes, count errors, leave switched-off routes out", () => {
    const s = [
      ...Array.from({ length: 19 }, (_, i) => ({ path: "/", kind: "page" as const, ms: 100 + i, ok: true, status: 200 })),
      { path: "/", kind: "page" as const, ms: 5000, ok: false, status: 500 },
      { path: "/api/health", kind: "api" as const, ms: 40, ok: true, status: 200 },
      { path: "/api/v1/catalog", kind: "api" as const, ms: 10, ok: false, status: 404, off: true },
    ];
    const [page, api] = summarize(s);
    expect(page).toMatchObject({ count: 20, errors: 1, errorPercent: 5, p50: 109, p95: 118 });
    expect(api).toMatchObject({ count: 1, errors: 0, p95: 40 });
    const j = judgeLoad([page, api], DEFAULT_LOAD_TARGETS);
    expect(j.pass).toBe(false); // 5% errors is over 1%
    expect(j.lines[0]).toMatch(/OVER errors 5%/);
    expect(judgeLoad([{ ...page, errors: 0, errorPercent: 0 }, api], DEFAULT_LOAD_TARGETS).pass).toBe(true);
  });
  it("targets: the doc's defaults, overridden by the Admin setting's lines", () => {
    expect(parseLoadTargets("")).toEqual({ pageP95: 1500, pageP99: 3000, apiP95: 500, errorPercent: 1 });
    expect(parseLoadTargets("page p95: 1200\napi p95: 300 ms, errors: 0.5%")).toEqual({ pageP95: 1200, pageP99: 3000, apiP95: 300, errorPercent: 0.5 });
    expect(loadTargetsRule("page p95: 1200")).toBeNull();
    expect(loadTargetsRule("fast please")).not.toBeNull();
    expect(SETTING_DEFAULTS.loadTestTargets).toBe("");
    const def = configDef("loadTestTargets")!;
    expect(validateConfig(def, "").ok).toBe(true);
    expect(validateConfig(def, "errors: 2").ok).toBe(true);
    expect(validateConfig(def, "errors two").ok).toBe(false);
    expect(CONFIG_EXPLANATIONS.loadTestTargets?.what).toBeTruthy();
  });
  it("the targets document lists every target, marked for Abraham", () => {
    const doc = readFileSync("docs/performance-targets.md", "utf8");
    for (const s of ["phone-sized screen", "Item pages", "Availability check", "New Booking save", "Phone webhook", "Cron jobs", "15 seconds", "pageLoadTargetSeconds", "loadTestTargets", "--i-know-this-is-production", "For Abraham"]) expect(doc, s).toContain(s);
  });
});

describe("CR-B141: a run against a tiny local stub server", () => {
  let server: Server;
  let base = "";
  const seen: { method: string; url: string }[] = [];
  beforeAll(async () => {
    server = createServer((req, res) => {
      seen.push({ method: req.method ?? "", url: req.url ?? "" });
      if (req.url === "/") return res.writeHead(200, { "content-type": "text/html" }).end('<a href="/rentals/castle-bouncer">Castle</a><a href="/pay/1">pay</a>');
      if (req.url === "/api/health") return res.writeHead(200).end('{"ok":true}');
      if (req.url === "/api/v1/catalog") return res.writeHead(404).end('{"error":"not available"}');
      if (req.url === "/rentals/castle-bouncer") return res.writeHead(200).end("<h1>Castle</h1>");
      res.writeHead(500).end("unexpected");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("sends only GETs to the listed routes, at the asked count, and judges them", async () => {
    const samples = await runLoad({ base, requests: 40, concurrency: 4 });
    expect(samples).toHaveLength(40);
    expect(seen.every((s) => s.method === "GET")).toBe(true);
    expect([...new Set(seen.map((s) => s.url))].sort()).toEqual(["/", "/api/health", "/api/v1/catalog", "/rentals/castle-bouncer"]);
    expect(seen.some((s) => s.url.startsWith("/pay"))).toBe(false);
    const reports = summarize(samples);
    expect(reports[0].count).toBe(20); // home and the item page
    expect(reports[1].count).toBe(10); // health; the switched-off catalog is left out
    expect(reports.every((r) => r.errors === 0)).toBe(true);
    const j = judgeLoad(reports, { pageP95: 5000, pageP99: 5000, apiP95: 5000, errorPercent: 0 });
    expect(j.pass).toBe(true);
    expect(j.lines.join("\n")).toMatch(/p50 \d+ ms/);
  });
  it("a server that is down counts as errors, not a crash", async () => {
    const samples = await runLoad({ base: "http://127.0.0.1:1", requests: 6, concurrency: 2, itemPaths: [], timeoutMs: 2000 });
    expect(samples).toHaveLength(6);
    expect(samples.every((s) => !s.ok && s.status === 0)).toBe(true);
    expect(judgeLoad(summarize(samples), DEFAULT_LOAD_TARGETS).pass).toBe(false);
  });
});
