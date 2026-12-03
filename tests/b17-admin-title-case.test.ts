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
        ...[...s.matchAll(/<(?:Section|PageHeader|Card|SectionNotActive)\b[^>]*\btitle="([^"{]+)"/g)].map((m) => m[1]),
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
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toMatch(/>Order Number \{\(await import\("@\/lib\/order-number"\)\)\.adminOrderNumber\(o\.id, /);
  });
  it("E5 (deep check Nov 30, 9:00 PM): buttons, links, options, table heads, summaries, dt, legend, label and Field / Stat labels are in Title Case too", () => {
    /*
     * Same approach as above: a plain literal label (no {expression} inside) is read straight from the source. An icon
     * before the words (<Icon ... />) is skipped. A dt / legend label keeps its colon ("What It Does:"). Text with an
     * arrow function in its attributes is not matched (a missed label, never a wrong one).
     */
    const EXCEPTIONS: Record<string, string> = {
      // checkbox lines that read as full sentences (capitals guide rule 2): sentence case on purpose
      "The accountant approved this chart of accounts": "checkbox statement, a full sentence",
      "Post now (if I’m allowed to approve it)": "checkbox, a full sentence",
      "Issue now (otherwise it’s saved as a draft)": "checkbox, a full sentence",
      "I approve these exact words": "approval checkbox, a full sentence (first person)",
      "I approve the notice wording above": "approval checkbox, a full sentence (first person)",
      "Keep this device signed in": "sign-in checkbox, a full sentence",
      // abbreviations and switch words (rule 4)
      IP: "abbreviation (internet address), stays as written",
      "On | Off": "switch text, not a title",
      "QuickBooks Desktop IIF": "brand name plus the IIF file abbreviation, both kept as written",
      "Excel File (.xlsx)": "file extension stays small",
      "CSV File (.csv)": "file extension stays small",
      // link words inside a sentence (the sentence stays in sentence case)
      bill: "link word in a table line (vendor · bill)",
      "open it": "link inside the sentence \"Changed and checked on its own page: open it.\"",
      change: "link inside a sentence (auto-replies default time)",
      "Add one in Staff": "link inside the sentence \"No active Delivery logins yet. Add one in Staff.\"",
      "set it in Delivery settings": "link inside a sentence on the delivery schedule",
      "Open its page": "link inside the sentence \"... Open its page and set it back to that.\" (Settings history)",
    };
    const icon = String.raw`(?:<[A-Z]\w*\b[^<>]*\/>\s*)?`;
    const tag = (t: string) => new RegExp(String.raw`<${t}\b[^<>]*>${icon}([^<{]+)<\/${t}>`, "g");
    const wrong: string[] = [];
    const roots = ["src/app/admin", "src/components/staff"];
    for (const f of [...roots.flatMap(files), "src/components/Sidebar.tsx"]) {
      const s = readFileSync(f, "utf8");
      const found = [
        ...["button", "Link", "a", "option", "th", "summary", "dt", "legend", "label"].flatMap((t) => [...s.matchAll(tag(t))].map((m) => m[1])),
        // a checkbox or radio label: <label ...><input ... /> Words</label>
        ...[...s.matchAll(/<input\b[^<>]*\/>\s*([^<{]+)<\/label>/g)].map((m) => m[1]),
        // Field / Stat / Save / SubmitButton / ConfirmSubmit / PrintButton / CopyLink / Row label="..."
        ...[...s.matchAll(/<(?:Field|Stat|Save|SubmitButton|ConfirmSubmit|PrintButton|CopyLink|Row)\b[^<>]*?\blabel="([^"{]+)"/g)].map((m) => m[1]),
        // ConfirmSubmit / SubmitButton children
        ...[...s.matchAll(/<(?:ConfirmSubmit|SubmitButton)\b[^<>]*>([^<{]+)<\/(?:ConfirmSubmit|SubmitButton)>/g)].map((m) => m[1]),
        // table heads: head={["...", "..."]}
        ...[...s.matchAll(/\bhead=\{\[([^\]]*)\]\}/g)].flatMap((m) => [...m[1].matchAll(/"([^"]*)"/g)].map((x) => x[1])),
      ];
      for (const raw of found) {
        const shown = raw.trim().replace(/&amp;/g, "&").replace(/&rsquo;/g, "’");
        if (/[=;]|&\w+;|^[\s·,+←→‹›&-]*$/.test(shown) || EXCEPTIONS[shown]) continue; // code fragments, entities, signs only
        const t = shown.replace(/:$/, "").replace(/^[+←‹·]\s*/, "").replace(/\s*[→›]$/, "").trim();
        if (isLabel(t) && titleCase(t) !== t) wrong.push(`${f}: "${t}" -> "${titleCase(t)}"`);
      }
    }
    expect(wrong).toEqual([]);
  });
  it("email addresses keep their small letters", () => {
    expect(readFileSync("src/app/admin/(app)/owner-settings/auto-replies/page.tsx", "utf8")).toContain("(info@hupupattractions.com)");
  });
});
