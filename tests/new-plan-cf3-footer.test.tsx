import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import SiteFooterView from "@/components/site/SiteFooterView";
import { footerExtra } from "@/components/site/SiteFooter";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { townsShown } from "@/lib/decided-alternatives";

const c = { logoUrl: null, categories: [], phoneDisplay: "(845) 777-7585", phoneE164: "+18457777585", email: "a@b.c" } as never;
const base = { officeHours: { lines: ["Sunday to Thursday: 9 AM to 6 PM"], today: "", openNow: false, note: "" }, serviceArea: { main: "Kiryas Joel", also: ["Monroe", "Chester"] } } as never;

describe("new plan CF-3: footer hours and service area (switch, Off)", () => {
  it("is off by default: the footer is contact only, as today", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).siteFooterHoursAreaOn).toBe(false);
    expect(footerExtra({ ...(base as object), footerHoursAreaOn: false } as never)).toBeUndefined();
    const html = renderToStaticMarkup(<SiteFooterView c={c} termsLink={false} />);
    expect(html).not.toContain("data-footer-hours");
    expect(html).not.toContain("data-footer-area");
  });
  it("on: the same hours lines and towns as their sections (the Service Area list, already without Middletown)", () => {
    const extra = footerExtra({ ...(base as object), footerHoursAreaOn: true, hoursShown: ["Sunday to Thursday: 9 AM to 6 PM"] } as never)!;
    expect(extra.towns).toEqual(["Kiryas Joel", "Monroe", "Chester"]);
    const html = renderToStaticMarkup(<SiteFooterView c={c} termsLink={false} extra={extra} />);
    expect(html).toContain("Sunday to Thursday: 9 AM to 6 PM");
    expect(html).toContain("Kiryas Joel, Monroe, Chester");
    expect(html).not.toMatch(/Middletown/);
    expect(townsShown(["Monroe", "Middletown"], {})).toEqual(["Monroe"]); // the list the footer takes
  });
  it("on: the hours are the home page's Our Hours list (lines the Owner hid are left out; audit Dec 3)", async () => {
    const { hoursShown } = await import("@/lib/decided-alternatives");
    const shown = hoursShown(["Monday to Thursday: 9 AM - 6 PM", "Customer Service: 9 AM - 5 PM"], { siteHoursHidden: "Customer Service" });
    const extra = footerExtra({ ...(base as object), footerHoursAreaOn: true, hoursShown: shown } as never)!;
    expect(extra.hours).toEqual(["Monday to Thursday: 9 AM - 6 PM"]);
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/lib/site-content.ts", "utf8")).toContain("d.hoursShown(websiteCsHoursLines(st)");
  });
});
