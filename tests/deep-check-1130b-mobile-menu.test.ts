import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import SiteHeader from "@/components/site/SiteHeader";
import { closeOnLink } from "@/components/site/MobileMenuClose";

/* Deep check Nov 30, 11:58 AM ET, B21: the phone-size menu stayed open over the page after tapping a link. Its links
   sit inside MobileMenuClose (a tap on a link removes the menu's open attribute); the menu still opens without
   JavaScript and its links are unchanged. */
describe("deep check 11:58 B21", () => {
  it("the mobile nav keeps every link, inside the menu", () => {
    const html = renderToStaticMarkup(createElement(SiteHeader, { logoUrl: null, phoneDisplay: "(845) 777-7585", phoneE164: "+18457777585" }));
    const details = html.slice(html.indexOf("<details"), html.indexOf("</details>"));
    expect(details).toContain('aria-label="Mobile"');
    for (const href of ["/#top", "/#rentals", "/#how-it-works", "/#service-area", "/#hours", "/#contact"]) expect(details).toContain(`href="${href}"`);
  });
  it("a tap on a link closes the menu; a tap elsewhere in it does not", () => {
    const removed: string[] = [];
    const menu = { removeAttribute: (a: string) => void removed.push(a) };
    const wrapper = { closest: (s: string) => (s === "details" ? menu : null) } as never;
    expect(closeOnLink({ closest: (s: string) => (s === "a" ? {} : null) } as never, wrapper)).toBe(true);
    expect(removed).toEqual(["open"]);
    expect(closeOnLink({ closest: () => null } as never, wrapper)).toBe(false);
    expect(removed).toEqual(["open"]);
  });
});
