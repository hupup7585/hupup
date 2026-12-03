import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SCREEN_SETTINGS_LINKS } from "@/lib/screen-settings-links";
import { SCREENS } from "@/lib/ivr/screens";
import { titleCase } from "@/lib/title-case";

describe("Phone screens: settings links for Phone Line items 24 and 26", () => {
  it("links only real screens, with Title Case labels", () => {
    for (const [id, links] of Object.entries(SCREEN_SETTINGS_LINKS)) {
      expect(id in SCREENS).toBe(true);
      for (const l of links) {
        expect(l.label).toBe(titleCase(l.label));
        expect(l.href.startsWith("/admin/phone/")).toBe(true);
      }
    }
  });

  it("covers box 25, the item-taken and nearest-date screens, and the street matches", () => {
    expect(SCREEN_SETTINGS_LINKS["added-menu"][0].href).toBe("/admin/phone/offers");
    expect(SCREEN_SETTINGS_LINKS.booked[0].href).toBe("/admin/phone/offers");
    expect(SCREEN_SETTINGS_LINKS["nearest-date"][0].href).toBe("/admin/phone/offers");
    expect(SCREEN_SETTINGS_LINKS["addr-street-pick"][0].href).toBe("/admin/phone/settings#address-steps");
  });

  it("the sidebar links the offers page and the screen page shows the links", () => {
    expect(readFileSync("src/components/Sidebar.tsx", "utf8")).toContain('"/admin/phone/offers"');
    expect(readFileSync("src/app/admin/(app)/phone/screens/[id]/page.tsx", "utf8")).toContain("data-screen-settings-links");
  });
});

describe("Phone screens: settings links for Phone Line items 23 and 28", () => {
  it("attraction links key 2 and 6 recordings; the welcome-back screens link Welcome Back", () => {
    expect(SCREEN_SETTINGS_LINKS.attraction[0].href).toBe("/admin/phone/settings#attractions");
    for (const id of ["book", "resume", "resume-added"]) expect(SCREEN_SETTINGS_LINKS[id].some((l) => l.href === "/admin/phone/settings#welcome-back")).toBe(true);
    const settings = readFileSync("src/app/admin/(app)/phone/settings/page.tsx", "utf8");
    expect(settings).toContain('id="attractions"');
    expect(settings).toContain('id="welcome-back"');
  });
});

describe("Phone screens: settings links for Phone Line item 25", () => {
  it("directions and the address lookup link Checkout Steps on the Phone", () => {
    for (const id of ["directions", "addr-lookup"]) expect(SCREEN_SETTINGS_LINKS[id][0].href).toBe("/admin/phone/settings#checkout-steps");
    expect(readFileSync("src/app/admin/(app)/phone/settings/page.tsx", "utf8")).toContain('id="checkout-steps"');
  });
});

describe("Phone screens: phone-wide settings (Phone Line items 30 to 32)", () => {
  it("the Phone screens list links hotline voice, errors and blocked callers, and the anchors exist", async () => {
    const { PHONE_WIDE_LINKS } = await import("@/lib/screen-settings-links");
    const settings = readFileSync("src/app/admin/(app)/phone/settings/page.tsx", "utf8");
    for (const l of PHONE_WIDE_LINKS) {
      expect(settings).toContain(`id="${l.href.split("#")[1]}"`);
      expect(l.label).toBe(titleCase(l.label));
    }
    expect(readFileSync("src/app/admin/(app)/phone/screens/page.tsx", "utf8")).toContain("data-phone-wide-links");
  });
});

describe("Phone screens: settings links for Phone Line items 26 and 27", () => {
  it("the email-ending and zip menus link their lists, and the anchors exist", () => {
    expect(SCREEN_SETTINGS_LINKS["catalog-ending"][0].href).toBe("/admin/phone/settings#email-endings");
    expect(SCREEN_SETTINGS_LINKS["addr-zip"][0].href).toBe("/admin/phone/settings#zip-menu");
    const settings = readFileSync("src/app/admin/(app)/phone/settings/page.tsx", "utf8");
    expect(settings).toContain('id="email-endings"');
    expect(settings).toContain('id="zip-menu"');
  });
});

describe("Phone screens: settings links for Hotline 44 and items 22 and 26", () => {
  it("house number, unit, item and street-letters screens link their settings; the anchors exist", () => {
    const settings = readFileSync("src/app/admin/(app)/phone/settings/page.tsx", "utf8");
    for (const id of ["addr-house", "addr-unit", "product", "addr-street-keys", "cats"]) {
      const l = SCREEN_SETTINGS_LINKS[id][0];
      expect(settings).toContain(`id="${l.href.split("#")[1]}"`);
      expect(l.label).toBe(titleCase(l.label));
    }
  });
});

describe("Phone screens list: Phone Line item 22's new screens are listed", () => {
  it("cats-more and qty-ask are screens with their key steps, lines and explanations", async () => {
    const { SCREENS, SCREEN_BY_CHOICE } = await import("@/lib/ivr/screens");
    const { SCREEN_EXPLANATIONS } = await import("@/lib/ivr/screen-explanations");
    const { PROMPTS } = await import("@/lib/ivr/prompts");
    expect(SCREEN_BY_CHOICE["cats-more-choice"]).toBe("cats-more");
    expect(SCREEN_BY_CHOICE["qty-choice"]).toBe("qty-ask");
    for (const id of ["cats-more", "qty-ask"]) {
      for (const l of SCREENS[id].lines) expect(l in PROMPTS).toBe(true);
      expect(SCREEN_EXPLANATIONS[id]?.what).toBeTruthy();
    }
  });
});
