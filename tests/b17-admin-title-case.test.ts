import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { titleCase } from "@/lib/title-case";

/*
 * Deep check Nov 30, 11:58, B17 (Admin column; capitals style guide rule 1): Admin page titles, card titles and field
 * labels are in Title Case (about 300 were sentence case). Capitals only, never a word changed. This keeps new ones in
 * Title Case: every plain heading (h1-h3), field label (className "label") and Section / PageHeader / Card title on the
 * Admin screens. Sentences (ending in . ! ? or :) and long help lines are left in sentence case, as the guide says.
 */
const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : f.endsWith(".tsx") ? [join(d, f)] : []));
const isLabel = (t: string) => t && !t.includes("@") /* email addresses stay small (rule 4) */ && !/[{}]/.test(t) && t.length <= 70 && !/[.!?:]$/.test(t) && t.split(/\s+/).length <= 9;

describe("B17: Admin headings and labels in Title Case", () => {
  it("every plain heading, field label and card title on the Admin screens is in Title Case", () => {
    const wrong: string[] = [];
    for (const f of files("src/app/admin")) {
      const s = readFileSync(f, "utf8");
      const found = [
        ...[...s.matchAll(/<h[123]\b[^>]*>([^<{]+)<\/h[123]>/g)].map((m) => m[1]),
        ...[...s.matchAll(/className="label"[^>]*>([^<{]+)</g)].map((m) => m[1]),
        ...[...s.matchAll(/<(?:Section|PageHeader|Card)\b[^>]*\btitle="([^"{]+)"/g)].map((m) => m[1]),
      ];
      for (const raw of found) {
        // the text as shown on screen (HTML entities read as their character; titleCase does not know entities: C6)
        const t = raw.trim().replace(/&amp;/g, "&").replace(/&rsquo;/g, "\u2019");
        if (isLabel(t) && titleCase(t) !== t) wrong.push(`${f}: "${t}" -> "${titleCase(t)}"`);
      }
    }
    expect(wrong).toEqual([]);
  });
  it("C6 (15:00 deep check): no broken HTML entity (&Amp;) and a heading followed by a value is in Title Case too", () => {
    const bad: string[] = [];
    for (const f of files("src")) {
      const s = readFileSync(f, "utf8");
      for (const m of s.matchAll(/&(Amp|Rsquo|Lsquo|Ldquo|Rdquo|Nbsp|Apos|Quot|Lt|Gt|Mdash|Ndash|Hellip);/g)) bad.push(`${f}: ${m[0]}`);
      if (f.startsWith("src/app/admin")) for (const m of s.matchAll(/<h1\b[^>]*>([^<{]+)\{/g)) if (isLabel(m[1].trim()) && titleCase(m[1].trim()) !== m[1].trim()) bad.push(`${f}: "${m[1].trim()}"`);
    }
    expect(bad).toEqual([]);
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain(">Order Number {orderNumber(o.id)}</h1>");
  });
  it("email addresses keep their small letters", () => {
    expect(readFileSync("src/app/admin/(app)/owner-settings/auto-replies/page.tsx", "utf8")).toContain("(info@hupupattractions.com)");
  });
});
