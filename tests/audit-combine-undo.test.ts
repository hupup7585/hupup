import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Payments audit (Dec 2, 2026, rule R6): Discount Combining saves are tagged, logged in Activity and have Undo. */
describe("Discount Combining: Undo and Activity", () => {
  it("is wired", () => {
    const a = readFileSync("src/app/admin/(app)/owner-settings/discount-combine/actions.ts", "utf8");
    expect(a).toContain('pageSaveTag("Discount Combining page")');
    expect(a).toContain('action: "settings.discount_combine"');
    expect(a).toContain('undoLastPageChange(["discountCombine"]');
    expect(a.match(/requireOwner\("[^"]+"\)/g)?.length).toBe(a.match(/export async function/g)?.length);
    expect(readFileSync("src/app/admin/(app)/owner-settings/discount-combine/page.tsx", "utf8")).toContain("data-combine-undo");
  });
});
