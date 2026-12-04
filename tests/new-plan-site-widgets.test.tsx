import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { announcementStyle, checkWidgetWords, contactButton, widgetWords } from "@/lib/site-widgets";
import { ContactButton } from "@/components/site/SiteFooter";

/* New plan, future phase as switches (Abraham, Dec 3, 2026, 1:39 PM): announcement popup and the corner Text Us /
   Call Us button. Off or today's way by default; new words draft (preview site only). */
const prod = { VERCEL_ENV: "production" };
const preview = { VERCEL_ENV: "preview" };

describe("popup and corner button", () => {
  it("today by default: banner, no button", () => {
    const d = SETTING_DEFAULTS as Record<string, unknown>;
    expect([d.siteAnnouncementStyle, d.siteContactButtonOn, d.siteWidgetWords]).toEqual(["banner", false, ""]);
    expect(announcementStyle({}, preview)).toBe("banner");
    expect(contactButton({}, preview)).toBeNull();
  });
  it("chosen: popup and button on the preview with draft words; on the live site only with all three own words", () => {
    expect(announcementStyle({ siteAnnouncementStyle: "popup" }, preview)).toBe("popup");
    expect(announcementStyle({ siteAnnouncementStyle: "popup" }, prod)).toBe("banner");
    expect(contactButton({ siteContactButtonOn: true }, prod)).toBeNull();
    expect(widgetWords({ siteWidgetWords: "close: Close\ntext: Text us" }, prod)).toBeNull();
    expect(contactButton({ siteContactButtonOn: true, siteWidgetWords: "close: Close\ntext: Send a text\ncall: Call now" }, prod)).toEqual({ close: "Close", text: "Send a text", call: "Call now" });
    expect(checkWidgetWords("color: red")).toMatch(/Names/);
    expect(checkWidgetWords("text: " + "x".repeat(31))).toMatch(/30/);
  });
  it("the button opens the phone's own text and call screens (Title Case words)", () => {
    const html = renderToStaticMarkup(<ContactButton words={{ text: "text us", call: "call us" }} phoneE164="+18457777585" />);
    expect(html).toContain('href="sms:+18457777585"');
    expect(html).toContain('href="tel:+18457777585"');
    expect(html).toContain(">Text Us<");
    expect(html).toContain(">Call Us<");
  });
  it("the home page and footer use them; the popup keeps no cookie", () => {
    expect(readFileSync("src/app/page.tsx", "utf8")).toContain('siteWidgets.announcementStyle(settings as Record<string, unknown>) === "popup"');
    expect(readFileSync("src/components/site/SiteFooter.tsx", "utf8")).toContain("{c.contactButton && <ContactButton");
    expect(readFileSync("src/components/site/AnnouncementPopup.tsx", "utf8")).not.toMatch(/document\.cookie/);
  });
  it("the popup closes with the Escape key and removes its listener (audit Dec 4)", () => {
    const src = readFileSync("src/components/site/AnnouncementPopup.tsx", "utf8");
    expect(src).toMatch(/e\.key === "Escape"\) shut\(\)/);
    expect(src).toMatch(/removeEventListener\("keydown", onKey\)/);
    expect(src.indexOf("useEffect(() => {\n    if (!open) return;")).toBeLessThan(src.indexOf("if (!open) return null;"));
  });
});
