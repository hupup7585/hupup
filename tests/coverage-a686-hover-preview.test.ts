import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

/* Coverage A686 (Appendix A p46): hover to preview, as a switch (Off = today). No new words: the catalog description. */
describe("A686 hover preview", () => {
  it("Off by default; editable; the category page shows the description on hover and on keyboard focus only when on", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteHoverPreviewOn).toBe(false);
    expect(configDef("siteHoverPreviewOn")?.mode).toBe("edit");
    const page = readFileSync("src/app/categories/[category]/page.tsx", "utf8");
    expect(page).toContain("siteHoverPreviewOn === true");
    expect(page).toMatch(/hover && i\.description\.trim\(\) && \(/);
    expect(page).toContain("group-hover:block group-focus-within:block");
    expect(page).toContain("{i.description}</p>");
  });
});
