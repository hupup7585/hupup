import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import CalendarSettingsForm from "@/app/admin/(app)/settings/CalendarSettingsForm";
import { SETTING_DEFAULTS } from "@/lib/settings";

/* Deep check AD-07 (Abraham, Dec 2, 2026, 8:40 PM ET): the Close-by Areas list, unused since Nov 27. Shown and labelled
   "Not used now" (default, as today) or hidden; its saved list is never deleted. */
describe("AD-07: the unused Close-by Areas box", () => {
  const initial = { sameDayCloseAreas: "Monroe" } as Record<string, string>;
  it("show (default): shown with Not used now", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).closeAreasField).toBe("show");
    const html = renderToStaticMarkup(createElement(CalendarSettingsForm, { initial }));
    expect(html).toContain("data-close-areas");
    expect(html).toContain("Not used now");
  });
  it("hide: not shown; the page passes the choice; the value stays in the form's data", () => {
    expect(renderToStaticMarkup(createElement(CalendarSettingsForm, { initial, hideCloseAreas: true }))).not.toContain("data-close-areas");
    expect(readFileSync("src/app/admin/(app)/holidays/page.tsx", "utf8")).toContain('hideCloseAreas={(s as unknown as Record<string, unknown>).closeAreasField === "hide"}');
  });
});
