import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/*
 * Website plan rule R1 (Abraham, Dec 2, 2026): the website's lists get buttons (Add, Edit, Remove, Reorder, On/Off) on
 * the Admin Website page: the home page sections (move, on/off; the locks kept) and the menu links (add, edit, remove,
 * move). Saving makes a draft of the same setting, with the same checks; the Owner publishes it in All settings.
 */
vi.mock("../src/app/admin/(app)/config/actions", () => ({ saveDraftAction: async () => undefined }));

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MenuLinksControl, SectionsControl } from "@/app/admin/(app)/website/ListControls";
import { HOME_SECTIONS, homeSections, homeSectionName } from "@/lib/home-sections";
import { NAV_DEFAULT } from "@/lib/site-nav";

describe("list buttons on the Website page", () => {
  it("sections: up, down and on/off per section; the top cannot move or turn off; Stay Informed cannot move", () => {
    const html = renderToStaticMarkup(createElement(SectionsControl, { initial: homeSections(undefined).map((x) => ({ key: x.key, name: homeSectionName(x.key), on: x.on })) }));
    for (const s of HOME_SECTIONS) expect(html).toContain(s.name.replace(/&/g, "&amp;"));
    expect(html).toContain('aria-label="Move Our Rentals up"');
    expect(html).toMatch(/aria-label="Move Top of the page \(slogan and Call to Book\) up" disabled=""/);
    expect(html).toMatch(/aria-label="Move Stay Informed down" disabled=""/);
    expect(html).toContain('name="key" value="siteHomeSections"');
    expect(html).toContain("Save as a Draft");
  });
  it("menu links: each link's name and address, up, down, remove, and Add a Link; saved as a draft of the menu links", () => {
    const html = renderToStaticMarkup(createElement(MenuLinksControl, { initial: NAV_DEFAULT.map(([a, b]) => [a, b] as [string, string]) }));
    for (const [name, href] of NAV_DEFAULT) {
      expect(html).toContain(`value="${name}"`);
      expect(html).toContain(`value="${href}"`);
    }
    expect(html).toContain('aria-label="Remove Hours"');
    expect(html).toContain("Add a Link");
    expect(html).toContain('name="key" value="siteNavLinks"');
  });
  it("the Website page shows both, Owner only", () => {
    const page = readFileSync("src/app/admin/(app)/website/page.tsx", "utf8");
    expect(page).toContain("await requireOwner()");
    expect(page).toContain("<SectionsControl");
    expect(page).toContain("<MenuLinksControl");
  });
});

describe("section switches name their section for screen readers", () => {
  it("each On box says which section it shows", async () => {
    const { SectionsControl } = await import("@/app/admin/(app)/website/ListControls");
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const html = renderToStaticMarkup(createElement(SectionsControl, { initial: [{ key: "hours", name: "Hours", on: true }] }));
    expect(html).toContain('aria-label="Show Hours"');
  });
});
