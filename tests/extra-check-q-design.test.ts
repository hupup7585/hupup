import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Extra check Q, the Design page (the one part never read closely; Hark for Abraham, Dec 1, 2026): a design preview
   with sample data only. It must stay read-only (no form action, every button disabled, no database), behind the
   sign-in, and its tab title and Settings link are in Title Case like its heading. */
const page = readFileSync("src/app/admin/(app)/design/page.tsx", "utf8");

describe("Extra check Q: the Design page", () => {
  it("reads and changes nothing: no database, no server action, every button disabled", () => {
    expect(page).not.toMatch(/@\/lib\/db|"use server"|action=\{/);
    const buttons = page.match(/<button[^>]*>/g) ?? [];
    expect(buttons.length).toBeGreaterThan(0);
    for (const b of buttons) expect(b, b).toContain("disabled");
  });
  it("is behind the staff sign-in", () => {
    expect(page).toContain("await requireAdmin();");
  });
  it("the tab title and the Settings link are in Title Case, like the heading; never indexed", () => {
    expect(page).toContain('title: "Staff Screens (Preview) · Hup Up Attractions", robots: { index: false }');
    expect(page).toContain('title="Staff Screens (Preview)"');
    expect(readFileSync("src/lib/settings-tiles.ts", "utf8")).toContain('["/admin/design", "Staff Screens (Preview)"]');
  });
});
