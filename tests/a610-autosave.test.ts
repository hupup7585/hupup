import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* A610: autosave of long Admin forms (adminAutosaveOn, Off). */
describe("autosave", () => {
  it("Off by default; added to Admin only while the switch is on", () => {
    expect(SETTING_DEFAULTS.adminAutosaveOn).toBe(false);
    expect(readFileSync("src/app/admin/(app)/layout.tsx", "utf8")).toContain("adminAutosaveOn === true && <FormAutosave />");
  });
  it("never keeps passwords, codes or card fields; clears on send; 7 days", () => {
    const c = readFileSync("src/components/admin/FormAutosave.tsx", "utf8");
    expect(c).toContain("!/pass|code|card|pin|otp/i.test(el.name)");
    expect(c).toContain("localStorage.removeItem(keyOf(f))");
    expect(c).toContain("const WEEK = 7 * 86400_000");
    expect(c).toContain("}, [pathname]);"); // audit (Dec 3): restores again on each Admin page, not only the first
  });
  it("marked forms", () => {
    expect(readFileSync("src/app/admin/(app)/messages/bulk/page.tsx", "utf8")).toContain('data-autosave="bulk-text"');
    expect(readFileSync("src/app/admin/(app)/campaigns/email/page.tsx", "utf8")).toContain('data-autosave="newsletter"');
  });
});
