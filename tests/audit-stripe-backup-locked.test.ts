import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/* Payments audit (Dec 2, 2026): the Stripe backup page has no Undo on purpose (R7: money); the page says why. */
describe("Stripe backup: locked, says why", () => {
  it("shows the locked note and has no undo action", () => {
    expect(readFileSync("src/app/admin/(app)/owner-settings/stripe-backup/page.tsx", "utf8")).toContain("data-stripe-backup-locked");
    expect(readFileSync("src/app/admin/(app)/owner-settings/stripe-backup/actions.ts", "utf8")).not.toMatch(/undo/i);
  });
});
