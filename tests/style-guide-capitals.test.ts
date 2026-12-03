import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { KEPT_CAPS, titleCase } from "@/lib/title-case";

/*
 * Capitals style guide (Abraham, Nov 30, 2026, 12:51 AM ET; docs/style-guide-capitals.md), rule 8: the build fails if
 * new ALL-CAPS text or "uppercase" styling (CSS text-transform: uppercase, or the uppercase class) appears in the pages,
 * the Admin screens, the shared components or the website copy, outside the exceptions of rule 4.
 */
function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p, ext) : ext.test(f) ? [p] : [];
  });
}
const SCREENS = [...files("src/app", /\.(tsx|css)$/), ...files("src/components", /\.tsx$/)];
const COPY = ["src/lib/site-copy.ts", "src/lib/sms-consent-copy.ts", "src/lib/catalog-request-copy.ts", "src/lib/site-words.ts", "src/lib/error-page-copy.ts", "src/lib/payments-closed.ts", "src/lib/late-payment.ts", "src/lib/unsubscribe.ts"];
const KEPT = new Set<string>(KEPT_CAPS);
/** Rule 7 (unclear, kept; on the decision list for Abraham): the words staff type to confirm a sensitive switch. */
/** Rule 4: SMS keywords stay ALL CAPS (the carrier keywords in the SMS Terms included). */
const SMS_KEYWORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "OPT", "OUT", "OPTOUT", "REVOKE", "HELP", "INFO", "START", "UNSTOP", "YES", "JOIN", "NO", "PROMO", "NOPROMO", "WRONG", "NUMBER"]);
/** Rule 7 (kept, on the decision list): the Terms headings are stored with every accepted Terms version (a legal record). */
const KEPT_FILES = ["src/app/terms/page.tsx"];
const TYPED_CODES = ["TURN ON CALL RECORDING", "TURN ON GOOGLE VOICE", "TURN ON PHONEPAY", "USE STRIPE", "TURN ON LIVE REFUNDS"];

/** Runs of two or more ALL-CAPS words in visible text (JSX text and quoted strings), the rule 4 words left out. */
function capsRuns(src: string): string[] {
  const out: string[] = [];
  const texts = [...src.matchAll(/>([^<>{}]+)[<{]/g), ...src.matchAll(/"([^"\n]{3,})"/g), ...src.matchAll(/`([^`\n]{3,})`/g)].map((m) => m[1]);
  for (const t of texts) {
    if (/\b(SELECT|INSERT|UPDATE|DELETE|WHERE|COALESCE|INTERVAL|RETURNING|THEN|ELSE|END AS|ORDER BY|AT TIME ZONE|CASE WHEN|IS NOT NULL|IS NULL|DESC|ASC|LIMIT)\b/.test(t)) continue; // SQL
    if (TYPED_CODES.some((c) => t.includes(c))) continue;
    for (const m of t.matchAll(/\b[A-Z][A-Z'’]+(?:[ .,&-]+[A-Z][A-Z'’]+)+\b/g)) {
      const words = m[0].split(/[ .,&-]+/).filter(Boolean);
      if (words.every((w) => KEPT.has(w) || SMS_KEYWORDS.has(w))) continue; // "STOP HELP", "AM ET"
      if (words.filter((w) => !KEPT.has(w)).length < 2 && words.length <= 2) continue; // one capital word next to a kept one ("NY ZIP")
      out.push(m[0]);
    }
  }
  return out;
}

describe("capitals style guide (rule 8)", () => {
  it("no uppercase styling (text-transform: uppercase or the uppercase class) in any page, Admin screen or component", () => {
    const bad = SCREENS.filter((f) => /\buppercase\b|text-transform:\s*uppercase|textTransform:\s*["']uppercase/.test(readFileSync(f, "utf8").replace(/toUpperCase/g, "")));
    expect(bad).toEqual([]);
  });

  it("no ALL-CAPS headings, labels or buttons in pages, Admin screens, components or website copy (rule 4 words excepted)", () => {
    const bad: string[] = [];
    for (const f of [...SCREENS.filter((x) => x.endsWith(".tsx") && !KEPT_FILES.some((k) => x.endsWith(k))), ...COPY]) for (const r of capsRuns(readFileSync(f, "utf8"))) bad.push(`${f}: ${r}`);
    expect(bad).toEqual([]);
  });

  it("the guide's examples and exceptions", () => {
    expect(titleCase("fun with hup up")).toBe("Fun with Hup Up");
    expect(titleCase("Review and pay")).toBe("Review and Pay");
    expect(titleCase("Back to homepage")).toBe("Back to Homepage");
    expect(titleCase("BRINGING SOMETHING SPECIAL TO EVERY OCCASION")).toBe("Bringing Something Special to Every Occasion");
    expect(titleCase("two-day rental")).toBe("Two-Day Rental");
    expect(titleCase("Step 1: read to the customer")).toBe("Step 1: Read to the Customer");
    expect(titleCase("HUP UP ATTRACTIONS INC.")).toBe("Hup Up Attractions Inc.");
    expect(titleCase("Reply STOP or HELP")).toBe("Reply STOP or HELP");
    expect(titleCase("Monroe, NY ZIP")).toBe("Monroe, NY ZIP");
    for (const w of ["a", "an", "the", "and", "but", "or", "nor", "for", "so", "yet", "as", "at", "by", "in", "of", "off", "on", "per", "to", "up", "via", "with"]) expect(titleCase(`Fun ${w} Rentals`)).toBe(`Fun ${w} Rentals`);
  });

  it("the guide is saved in the repo and named in CLAUDE.md", () => {
    const guide = readFileSync("docs/style-guide-capitals.md", "utf8");
    for (const s of ["Title Case", "sentence case", "ALL-CAPS", "Shabbos", "Change ONLY capitals", "decision list"]) expect(guide).toContain(s);
    expect(readFileSync("CLAUDE.md", "utf8")).toContain("docs/style-guide-capitals.md");
  });

  it("Abraham's approved exact words (Nov 30, 2026, 12:52 AM ET)", async () => {
    expect(readFileSync("src/lib/page-meta.ts", "utf8")).toContain('pay: { title: "Review and Pay | Hup Up Attractions"'); // WB-44: from page-meta
    const { ERROR_PAGE_BUTTON } = await import("@/lib/error-page-copy");
    expect(ERROR_PAGE_BUTTON).toBe("Back to Homepage");
    const { SLOGAN } = await import("@/lib/site-copy");
    expect(SLOGAN).toBe("Bringing Something Special to Every Occasion");
  });
});
