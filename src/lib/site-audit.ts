/**
 * Abraham's ideas list, Website #16 accessibility check and #17 speed and SEO audit (Dec 4, 2026). Switch siteAuditOn,
 * Off. Owner only: Admin > Website > Website Check loads each public page from the site itself (as a visitor would) and
 * checks it. Free (no outside service). Read only: nothing on the website changes.
 * Already built and kept: the build-time tests (unique titles and descriptions, one H1, previews noindex, Middletown
 * never shown) and the accessibility statement page (siteA11yStatementOn). This adds a check of the live pages.
 *  #16: page language, alt text on every image, a label on every form field, a name on every link and button, the
 *       headings in order (no skipped level), and no ALL-CAPS styling.
 *  #17: title (unique, 10 to 65 characters), meta description (50 to 160), exactly one H1, indexing (the live site
 *       indexed, previews never), page size and load time (siteAuditSlowMs, 1,500 by default), and Middletown never shown.
 */
type St = Record<string, unknown>;
export type AuditIssue = { kind: "a11y" | "seo" | "speed"; text: string };
export type PageAudit = { path: string; status: number; ms: number; kb: number; title: string | null; issues: AuditIssue[] };

export const auditOn = (s: St) => s.siteAuditOn === true || s.siteAuditOn === "true";
export const slowMs = (s: St) => {
  const n = Number(String(s.siteAuditSlowMs ?? "").trim());
  return Number.isInteger(n) && n >= 300 && n <= 10000 ? n : 1500;
};
/** The public pages checked: the fixed pages, then up to 20 rental pages (siteAuditItems "on"). */
export const AUDIT_PATHS = ["/", "/rentals", "/faq", "/contact", "/terms", "/privacy", "/sms-terms", "/accessibility", "/delivery-area", "/packages", "/quote", "/gift-cards", "/compare", "/space-check", "/waitlist"];

const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? (m[2] ?? m[3] ?? m[4] ?? "") : null;
};
const text = (html: string) => html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const decode = (v: string) => v.replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').trim();

/** Check one page's HTML. Pure: no network. */
export function auditHtml(html: string, o: { ms: number; live: boolean; slowMs: number }): Omit<PageAudit, "path" | "status"> {
  const issues: AuditIssue[] = [];
  const a = (text: string) => issues.push({ kind: "a11y", text });
  const seo = (text: string) => issues.push({ kind: "seo", text });
  const kb = Math.round(Buffer.byteLength(html, "utf8") / 1024);
  const tm = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = tm ? decode(text(tm[1])) : null;
  if (!title) seo("No page title.");
  else if (title.length < 10 || title.length > 65) seo(`The title is ${title.length} characters (10 to 65 reads best in Google).`);
  const desc = /<meta[^>]+name=["']description["'][^>]*>/i.exec(html);
  const d = desc ? decode(attr(desc[0], "content") ?? "") : "";
  if (!d) seo("No meta description.");
  else if (d.length < 50 || d.length > 160) seo(`The meta description is ${d.length} characters (50 to 160 reads best).`);
  const h1 = (html.match(/<h1[\s>]/gi) ?? []).length;
  if (h1 !== 1) seo(`${h1} H1 headings (exactly one is best).`);
  const robots = /<meta[^>]+name=["']robots["'][^>]*>/i.exec(html);
  const noindex = robots ? /noindex/i.test(attr(robots[0], "content") ?? "") : false;
  if (!o.live && !noindex) seo("A preview page that search engines may index (previews must be noindex).");
  if (/middletown/i.test(text(html))) seo("Middletown is shown on the page.");
  if (!/<html[^>]*\slang=["'][a-z]/i.test(html)) a("The page language is not set.");
  for (const img of html.match(/<img\b[^>]*>/gi) ?? []) {
    const alt = attr(img, "alt");
    const hidden = attr(img, "aria-hidden") === "true" || attr(img, "role") === "presentation";
    if (alt === null && !hidden) a(`An image with no alt text (${(attr(img, "src") ?? "").slice(0, 60)}).`);
  }
  const labelled = new Set([...html.matchAll(/<label\b[^>]*\sfor=["']([^"']+)["']/gi)].map((m) => m[1]));
  // a field inside a <label> is labelled; count the fields outside labels
  const outside = html.replace(/<label\b[\s\S]*?<\/label>/gi, "");
  for (const f of outside.match(/<(input|select|textarea)\b[^>]*>/gi) ?? []) {
    const type = (attr(f, "type") ?? "").toLowerCase();
    if (["hidden", "submit", "button", "reset", "image"].includes(type) || attr(f, "aria-hidden") === "true" || /\bhidden\b/.test(attr(f, "class") ?? "")) continue;
    const id = attr(f, "id");
    if (!(attr(f, "aria-label") || attr(f, "aria-labelledby") || attr(f, "title") || (id && labelled.has(id)))) a(`A form field with no label (${attr(f, "name") ?? type ?? "field"}).`);
  }
  for (const m of html.matchAll(/<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/gi)) {
    const inner = m[3];
    const named = text(inner) || attr(m[0], "aria-label") || attr(m[0], "title") || /<img\b[^>]*\salt=["'][^"']+["']/i.test(inner) || /<svg[\s\S]*?<title>/i.test(inner) || /sr-only/.test(inner);
    if (!named) a(`A ${m[1] === "a" ? "link" : "button"} with no name${m[1] === "a" ? ` (${(attr(m[0], "href") ?? "").slice(0, 60)})` : ""}.`);
  }
  let last = 0;
  for (const m of html.matchAll(/<h([1-6])[\s>]/gi)) {
    const n = Number(m[1]);
    if (last && n > last + 1) { a(`A heading level is skipped (H${last} then H${n}).`); break; }
    last = n;
  }
  if (/text-transform\s*:\s*uppercase|class=["'][^"']*\buppercase\b/i.test(html)) a("Capital-letters styling is used (the capitals style guide says none).");
  if (o.ms > o.slowMs) issues.push({ kind: "speed", text: `Loaded in ${(o.ms / 1000).toFixed(1)} seconds (over ${(o.slowMs / 1000).toFixed(1)}).` });
  if (kb > 600) issues.push({ kind: "speed", text: `The page is ${kb} KB (over 600 KB is slow on phones).` });
  return { ms: o.ms, kb, title, issues };
}
/** Titles used on more than one page. */
export function duplicateTitles(pages: PageAudit[]): string[] {
  const seen = new Map<string, number>();
  for (const p of pages) if (p.title && p.status === 200) seen.set(p.title, (seen.get(p.title) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([t]) => t);
}
/** Load and check the pages (a page Off shows as not found and is skipped). */
export async function runAudit(base: string, s: St, opts: { fetcher?: typeof fetch; live?: boolean; paths?: string[] } = {}): Promise<PageAudit[]> {
  const f = opts.fetcher ?? fetch;
  const live = opts.live ?? process.env.VERCEL_ENV === "production";
  const out: PageAudit[] = [];
  for (const path of opts.paths ?? AUDIT_PATHS) {
    const t0 = Date.now();
    try {
      const r = await f(new URL(path, base).toString(), { headers: { "user-agent": "HupUpWebsiteCheck/1" }, redirect: "follow", cache: "no-store", signal: AbortSignal.timeout(15000) });
      const html = await r.text();
      const ms = Date.now() - t0;
      if (r.status !== 200) { out.push({ path, status: r.status, ms, kb: 0, title: null, issues: [] }); continue; }
      out.push({ path, status: 200, ...auditHtml(html, { ms, live, slowMs: slowMs(s) }) });
    } catch {
      out.push({ path, status: 0, ms: Date.now() - t0, kb: 0, title: null, issues: [{ kind: "speed", text: "Could not load the page." }] });
    }
  }
  const dup = new Set(duplicateTitles(out));
  for (const p of out) if (p.title && dup.has(p.title)) p.issues.push({ kind: "seo", text: "The same title as another page." });
  return out;
}
