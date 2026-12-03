/**
 * CR-B141 (Dec 3, 2026): the load test before launch. scripts/load-test.ts sends many read-only GET requests at once
 * (Node's own fetch, a small concurrency pool; free, no outside service) and this file holds the parts that can be
 * tested without a network: the target list, the production refusal, the percentile maths and the verdict.
 *
 * Read only, by design: ROUTES below is the whole list of what the script may call, every one a GET of a public page
 * or a read-only route. It never calls booking, payment, phone, text or cron routes, never creates an order and never
 * sends a message. The targets come from docs/performance-targets.md (proposed, waiting for Abraham); the Admin
 * setting loadTestTargets (blank = these defaults) is passed to the script by hand, the way pageLoadTargetSeconds is
 * passed to scripts/page-speed.ts.
 */

/** What the script may call: method GET only. `kind` picks the target it is judged against. */
export type LoadRoute = { path: string; kind: "page" | "api"; note: string };
export const ROUTES: readonly LoadRoute[] = [
  { path: "/", kind: "page", note: "home page" },
  { path: "/api/health", kind: "api", note: "health check (one SELECT 1, no data)" },
  { path: "/api/v1/catalog", kind: "api", note: "public catalog (answers 404 while siteCatalogApiOn is Off: counted as switched off)" },
] as const;
/** Item pages are found on the home page (links to /rentals/<item>), at most this many. */
export const MAX_ITEM_PAGES = 5;
/** Paths an item page may have (read from the home page; anything else is ignored). */
export const ITEM_PATH = /^\/rentals\/[a-z0-9][a-z0-9-]{0,80}$/;
/** Never called, whatever is passed: booking, payment, phone, texts, email, cron, Admin and staff routes. */
export const NEVER = /^\/(?:api\/(?:voice|voice-audio|voice-watch|pay-voice|sms|stripe|sola|cron|admin|email|v1\/staff|voicemail|auth|unsubscribe|visit|preview)\b|admin\b|book\b|booking\b|reserve\b|pay\b|paid\b|order\b|invoice\b)/i;

/** Hosts the script refuses without --i-know-this-is-production (the live site and its subdomains). */
export const PRODUCTION_HOSTS = ["hupupattractions.com"] as const;

export function isProductionHost(url: string, extra: string[] = []): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return false;
  }
  return [...PRODUCTION_HOSTS, ...extra.map((h) => h.trim().toLowerCase()).filter(Boolean)].some((p) => host === p || host.endsWith(`.${p}`));
}

/**
 * Why the run is refused ("" = it may run). Production needs the exact flag; only http and https; the address must be
 * a plain site address (no path, so a route can never be pointed elsewhere).
 */
export function refuseTarget(base: string, flags: { production?: boolean; extraProductionHosts?: string[] } = {}): string {
  let u: URL;
  try {
    u = new URL(base);
  } catch {
    return "Not a web address. Example: http://localhost:3000 (a local next start) or a preview address.";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "Only http or https addresses.";
  if (u.pathname !== "/" || u.search || u.hash) return "Give the site address only (no path), for example https://my-preview.vercel.app.";
  if (isProductionHost(base, flags.extraProductionHosts) && !flags.production) return `${u.hostname} is the live site. The load test does not run against production unless --i-know-this-is-production is passed.`;
  return "";
}

/** Nearest-rank percentile (p in 0..100) of the times; null for no times. */
export function percentile(values: number[], p: number): number | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const rank = Math.ceil((Math.min(100, Math.max(0, p)) / 100) * v.length);
  return v[Math.max(0, rank - 1)];
}

/** The targets the script judges (milliseconds for times, percent for errors). */
export type LoadTargets = { pageP95: number; pageP99: number; apiP95: number; errorPercent: number };
/** docs/performance-targets.md, proposed for Abraham (blank Admin setting = these). */
export const DEFAULT_LOAD_TARGETS: LoadTargets = { pageP95: 1500, pageP99: 3000, apiP95: 500, errorPercent: 1 };
const TARGET_KEYS: Record<string, keyof LoadTargets> = { "page p95": "pageP95", "page p99": "pageP99", "api p95": "apiP95", errors: "errorPercent" };

/**
 * The Admin setting loadTestTargets: one "name: number" per line or comma, names "page p95", "page p99", "api p95"
 * (milliseconds) and "errors" (percent). Blank = the defaults; a name left out keeps its default.
 */
export function parseLoadTargets(v: unknown): LoadTargets {
  const out = { ...DEFAULT_LOAD_TARGETS };
  for (const part of String(v ?? "").split(/[\n,]/)) {
    const m = /^\s*([a-z0-9 ]+?)\s*:\s*(\d+(?:\.\d+)?)\s*(?:ms|%)?\s*$/i.exec(part);
    const key = m ? TARGET_KEYS[m[1].toLowerCase().replace(/\s+/g, " ")] : undefined;
    if (key) out[key] = Number(m![2]);
  }
  return out;
}

/** The Admin rule for loadTestTargets (null = fine). */
export function loadTargetsRule(v: string): string | null {
  for (const part of v.split(/[\n,]/)) {
    if (!part.trim()) continue;
    const m = /^\s*([a-z0-9 ]+?)\s*:\s*(\d+(?:\.\d+)?)\s*(?:ms|%)?\s*$/i.exec(part);
    if (!m || !TARGET_KEYS[m[1].toLowerCase().replace(/\s+/g, " ")]) return 'Write lines like "page p95: 1500", "page p99: 3000", "api p95: 500" and "errors: 1", or leave it blank (the defaults).';
  }
  return null;
}

/** One request's result. `off` = the route is switched off on this site (404 on a route that may be off). */
export type Sample = { path: string; kind: LoadRoute["kind"]; ms: number; ok: boolean; status: number; off?: boolean };
export type KindReport = { kind: LoadRoute["kind"]; count: number; p50: number | null; p95: number | null; p99: number | null; errors: number; errorPercent: number };

export function summarize(samples: Sample[]): KindReport[] {
  return (["page", "api"] as const).map((kind) => {
    const s = samples.filter((x) => x.kind === kind && !x.off);
    const ok = s.filter((x) => x.ok).map((x) => x.ms);
    const errors = s.length - ok.length;
    return { kind, count: s.length, p50: percentile(ok, 50), p95: percentile(ok, 95), p99: percentile(ok, 99), errors, errorPercent: s.length ? Math.round((errors / s.length) * 10000) / 100 : 0 };
  });
}

/** Each report against the targets: lines to print and whether everything passed. */
export function judgeLoad(reports: KindReport[], t: LoadTargets): { lines: string[]; pass: boolean } {
  const lines: string[] = [];
  let pass = true;
  const ms = (n: number | null) => (n === null ? "-" : `${Math.round(n)} ms`);
  for (const r of reports) {
    if (!r.count) continue;
    const checks: [string, boolean][] =
      r.kind === "page"
        ? [[`p95 ${ms(r.p95)} (target ${t.pageP95} ms)`, r.p95 !== null && r.p95 <= t.pageP95], [`p99 ${ms(r.p99)} (target ${t.pageP99} ms)`, r.p99 !== null && r.p99 <= t.pageP99]]
        : [[`p95 ${ms(r.p95)} (target ${t.apiP95} ms)`, r.p95 !== null && r.p95 <= t.apiP95]];
    checks.push([`errors ${r.errorPercent}% (target ${t.errorPercent}% or less)`, r.errorPercent <= t.errorPercent]);
    for (const [, ok] of checks) if (!ok) pass = false;
    lines.push(`${r.kind === "page" ? "Pages" : "Read-only routes"}: ${r.count} requests, p50 ${ms(r.p50)}; ${checks.map(([l, ok]) => `${ok ? "ok" : "OVER"} ${l}`).join("; ")}`);
  }
  if (!lines.length) {
    lines.push("No requests were judged.");
    pass = false;
  }
  return { lines, pass };
}

/** Item pages linked from the home page HTML (read only), at most MAX_ITEM_PAGES, never a NEVER path. */
export function itemPathsFrom(html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/href="(\/rentals\/[^"?#]+)[^"]*"/g)) {
    const p = m[1];
    if (ITEM_PATH.test(p) && !NEVER.test(p)) out.add(p);
    if (out.size >= MAX_ITEM_PAGES) break;
  }
  return [...out];
}

/** The routes one run calls: ROUTES plus the item pages, all GET, never a NEVER path. */
export function planRoutes(itemPaths: string[]): LoadRoute[] {
  const items = itemPaths.filter((p) => ITEM_PATH.test(p) && !NEVER.test(p)).slice(0, MAX_ITEM_PAGES).map((path) => ({ path, kind: "page" as const, note: "item page" }));
  return [...ROUTES, ...items].filter((r) => !NEVER.test(r.path));
}

/** Routes that may answer 404 because the Owner switched them off (counted as off, not as errors). */
const MAY_BE_OFF = new Set(["/api/v1/catalog"]);

export type RunOptions = { base: string; requests: number; concurrency: number; timeoutMs?: number; fetchImpl?: typeof fetch; itemPaths?: string[] };

/**
 * Sends `requests` GET requests, spread over the routes in turn, with at most `concurrency` at once. GET only: the
 * method is fixed here and nothing is ever sent in a body.
 */
export async function runLoad(opts: RunOptions): Promise<Sample[]> {
  const f = opts.fetchImpl ?? fetch;
  const base = opts.base.replace(/\/$/, "");
  let items = opts.itemPaths;
  if (!items) {
    try {
      const home = await f(`${base}/`, { method: "GET", redirect: "follow" });
      items = itemPathsFrom(await home.text());
    } catch {
      items = [];
    }
  }
  const routes = planRoutes(items);
  const total = Math.max(1, Math.min(5000, Math.floor(opts.requests)));
  const workers = Math.max(1, Math.min(50, Math.floor(opts.concurrency)));
  const samples: Sample[] = [];
  let next = 0;
  const one = async (r: LoadRoute) => {
    const t = performance.now();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 15_000);
    try {
      const res = await f(`${base}${r.path}`, { method: "GET", redirect: "follow", signal: ctl.signal, headers: { "user-agent": "hupup-load-test" } });
      await res.arrayBuffer();
      const ms = performance.now() - t;
      const off = res.status === 404 && MAY_BE_OFF.has(r.path);
      samples.push({ path: r.path, kind: r.kind, ms, status: res.status, ok: res.status >= 200 && res.status < 400, ...(off ? { off } : {}) });
    } catch {
      samples.push({ path: r.path, kind: r.kind, ms: performance.now() - t, status: 0, ok: false });
    } finally {
      clearTimeout(timer);
    }
  };
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (next < total) {
        const n = next++;
        await one(routes[n % routes.length]);
      }
    }),
  );
  return samples;
}
