import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";

/* Recording Studio on a tablet (spec: works on a tablet with big touch targets). Every button, link button, input and
   select in the studio screens is at least 44 px tall (min-h-11 or min-h-12, or a 24 px checkbox inside a label), and
   nothing has a fixed width wider than a 768 px tablet screen. */
const DIR = "src/app/admin/(app)/phone/studio";
const files = readdirSync(DIR).filter((f) => f.endsWith(".tsx")).map((f) => [f, readFileSync(`${DIR}/${f}`, "utf8")] as const);

describe("Recording Studio: tablet size", () => {
  it("every control is a big touch target", () => {
    const bad: string[] = [];
    for (const [f, src] of files) {
      for (const m of src.matchAll(/<(button|select|textarea|input)\b[^>]*>/g)) {
        const tag = m[0];
        if (/type="(checkbox|hidden|file)"/.test(tag) || /className="sr-only"/.test(tag)) continue;
        if (/\{\.\.\.|className=\{`\$\{dark/.test(tag)) continue; // the shared big button helper
        if (!/min-h-(1[1-9]|[2-9]\d)\b|\bbig\b|\bh-1[12]\b/.test(tag)) bad.push(`${f}: ${tag.slice(0, 90)}`);
      }
      for (const m of src.matchAll(/type="checkbox"[^>]*>/g)) if (!/h-6 w-6/.test(m[0])) bad.push(`${f}: small checkbox ${m[0].slice(0, 60)}`);
    }
    expect(bad).toEqual([]);
  });
  it("no fixed width wider than a tablet", () => {
    for (const [f, src] of files) for (const m of src.matchAll(/\b(?:w|min-w)-\[(\d+)px\]/g)) expect(Number(m[1]), f).toBeLessThanOrEqual(768);
  });
});
