import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Abraham, Nov 28, 2026 ("not centered"): period and filter pills center their words and match the button height. */
describe("Admin pills", () => {
  it("one shared pill style: words centered both ways, 42px like the Download CSV button", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(/\.pill \{\s*@apply inline-flex min-h-\[2\.625rem\] items-center justify-center px-4 py-0 text-center leading-none;/);
  });
  it("every period and filter pill uses it", () => {
    for (const [f, n] of [["src/app/admin/(app)/page.tsx", 1], ["src/app/admin/(app)/bookkeeping/page.tsx", 2], ["src/app/admin/tasks/page.tsx", 2], ["src/app/admin/(app)/phone/prompts/page.tsx", 2]] as const) {
      const src = readFileSync(f, "utf8");
      expect(src.match(/className=\{`pill rounded-full/g)?.length, f).toBe(n);
      expect(src, f).not.toMatch(/className=\{`rounded-full (border )?px-\d/);
    }
  });
});
