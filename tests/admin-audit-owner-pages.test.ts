import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/* Admin deep audit (Dec 4, 2026): every page under Settings (owner-settings) checks the Owner (or a permission the Owner
   gave) itself, not only the signed-in check every Admin page has. A page that only forwards to another address shows
   nothing, so it needs no check. */
function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? pages(p) : n === "page.tsx" ? [p] : [];
  });
}
const ROOT = "src/app/admin/(app)/owner-settings";

describe("Admin deep audit: every Settings page checks the Owner", () => {
  const all = pages(ROOT);
  it("finds the Settings pages", () => {
    expect(all.length).toBeGreaterThanOrEqual(20);
  });
  it("each page checks the Owner or a permission, or only forwards", () => {
    const missing = all.filter((f) => {
      const s = readFileSync(f, "utf8");
      if (/requireOwner|requirePermission|requireRole/.test(s)) return false;
      const forwardOnly = /\bredirect\(/.test(s) && !/<[A-Za-z]/.test(s) && !/\bdb\b|getSettings|await import/.test(s);
      return !forwardOnly;
    });
    expect(missing).toEqual([]);
  });
  it("the Admin layout signs everyone in first", () => {
    expect(readFileSync("src/app/admin/(app)/layout.tsx", "utf8")).toMatch(/await requireAdmin\(\)/);
  });
});
