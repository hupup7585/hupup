import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { KICKER_COLOR, SectionTitle } from "@/components/site/parts";

/*
 * Abraham (Nov 30, 2026, 10:44 PM ET, via Hark): the small kicker words above each section title are the softer navy
 * again (text-hu-deep/70), not the title's full navy, and still pass WCAG AA (4.5:1 for this small text). Capitals and
 * Title Case unchanged. The contrast is worked out here from the brand colors in globals.css.
 */
const css = readFileSync("src/app/globals.css", "utf8");
const color = (name: string) => css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, "i"))![1];
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (c: number[]) => {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (fg: number[], bg: number[]) => {
  const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
};
/** text-hu-deep/NN drawn on a background */
const onBg = (cls: string, bgHex: string) => {
  const alpha = Number(cls.match(/\/(\d+)$/)![1]) / 100;
  const bg = rgb(bgHex);
  const fg = rgb(color("hu-deep")).map((v, i) => Math.round(alpha * v + (1 - alpha) * bg[i]));
  return contrast(fg, bg);
};
const BG = { white: "#ffffff", tint: color("hu-tint"), sky: color("hu-sky") } as const;

describe("section kickers: the softer navy, still WCAG AA", () => {
  it("on white it is exactly text-hu-deep/70 again (as before Nov 6), never the title's full navy", () => {
    expect(KICKER_COLOR.white).toBe("text-hu-deep/70");
    const html = renderToStaticMarkup(createElement(SectionTitle, { kicker: "Never miss a deal", title: "Stay Informed" }));
    expect(html).toMatch(/<p class="[^"]*text-hu-deep\/70[^"]*" data-kicker="true">Never Miss a Deal<\/p>/); // Title Case kept
    expect(html).not.toMatch(/data-kicker[^>]*>[A-Z ]{6,}</); // no ALL CAPS
  });

  it("every kicker color passes 4.5:1 on its own background, and each is softer than full navy", () => {
    for (const on of Object.keys(KICKER_COLOR) as (keyof typeof KICKER_COLOR)[]) {
      const ratio = onBg(KICKER_COLOR[on], BG[on]);
      expect(ratio, `${on}: ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
      expect(KICKER_COLOR[on]).toMatch(/^text-hu-deep\/(70|75|80|85)$/);
    }
    // /70 itself would fail on the tint and sky sections, which is why those take the next step up
    expect(onBg("text-hu-deep/70", BG.tint)).toBeLessThan(4.5);
    expect(onBg("text-hu-deep/70", BG.sky)).toBeLessThan(4.5);
  });

  it("each section title names its background, matching the section it sits in", () => {
    const page = readFileSync("src/app/page.tsx", "utf8");
    // the words come from Admin (website W6 / W7); each white section leaves `on` at its default
    const titleIn = (html: string, sectionStart: RegExp) => {
      const at = html.search(sectionStart);
      expect(at, String(sectionStart)).toBeGreaterThan(-1);
      return html.slice(at).match(/<SectionTitle [^>]*\/>/)![0];
    };
    for (const id of ["rentals", "how-it-works", "contact"]) {
      expect(page).toMatch(new RegExp(`<section id="${id}" className="[^"]*bg-white`));
      expect(titleIn(page, new RegExp(`<section id="${id}"`)), id).not.toMatch(/ on="/);
    }
    expect(page).toMatch(/<section id="hours"[^>]*bg-hu-tint/);
    expect(titleIn(page, /<section id="hours"/)).toContain('on="tint"');
    const stay = readFileSync("src/components/site/StayInformed.tsx", "utf8");
    expect(stay).toMatch(/bg-hu-tint/);
    expect(titleIn(stay, /<section id="stay-informed"/)).toContain('on="tint"');
    for (const f of ["src/components/site/ServiceArea.tsx", "src/components/site/ServiceAreaC.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toMatch(/<section [^>]*bg-hu-sky/);
      expect(titleIn(src, /<section /), f).toContain('on="sky"');
    }
  });

  it("the other small eyebrows on white cards use the same soft color (Service Area cards, the hero's Call to Book)", () => {
    for (const f of ["src/components/site/ServiceArea.tsx", "src/components/site/ServiceAreaC.tsx"]) expect(readFileSync(f, "utf8"), f).toMatch(/const EYEBROW = "[^"]*text-hu-deep\/70"/);
    const page = readFileSync("src/app/page.tsx", "utf8");
    expect(page).toContain('<p className="text-sm font-extrabold tracking-[0.18em] text-hu-deep/70">{titleCase(w.labels.callCard)}</p>');
    expect(page).toContain('<p className="text-sm font-extrabold tracking-[0.18em] text-hu-deep/70">{titleCase(step)}</p>');
  });
});
