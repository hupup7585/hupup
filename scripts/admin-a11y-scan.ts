import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * O67 (Phase 1; Complete Rental System p17 "accessibility"): a plain scan of the Admin screens for images without alt
 * text and drop-downs or text boxes with no label a screen reader can read (no aria-label, id or surrounding <label>).
 * A heuristic: a label given by a parent component can show as a finding. Used by tests/o67-admin-accessibility.test.ts.
 */
export type A11yFinding = { file: string; line: number; what: "img" | "select" | "textarea" };

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".tsx") ? [p] : [];
  });
}

export function scanAdmin(roots = ["src/app/admin", "src/components/staff"]): A11yFinding[] {
  const out: A11yFinding[] = [];
  for (const f of roots.flatMap(files)) {
    const s = readFileSync(f, "utf8");
    const line = (i: number) => s.slice(0, i).split("\n").length;
    for (const m of s.matchAll(/<img\b[^>]*?\/?>/gs)) if (!m[0].includes("alt=")) out.push({ file: f, line: line(m.index!), what: "img" });
    for (const m of s.matchAll(/<(select|textarea)\b[^>]*?>/gs)) {
      if (/aria-label|aria-labelledby|\bid=/.test(m[0])) continue;
      const before = s.slice(Math.max(0, m.index! - 400), m.index!);
      if (before.lastIndexOf("<label") > before.lastIndexOf("</label>")) continue;
      out.push({ file: f, line: line(m.index!), what: m[1] as "select" | "textarea" });
    }
  }
  return out;
}

if (process.argv[1]?.endsWith("admin-a11y-scan.ts")) for (const x of scanAdmin()) console.log(`${x.file}:${x.line} ${x.what} without a label`);
