/**
 * WB-38 (deep check website, Dec 2, 2026): logo previews and the Service Area card style.
 *  - The logo on a light-blue tile, one switch each: header, footer (instead of the written name on navy), and the
 *    browser tab icon. All off = today.
 *  - Service Area cards: today (Option C, the approved hero card style), A (soft white cards), B (outlined cards with a
 *    yellow top accent), the styles Abraham reviewed on /admin/mockups/service-area.
 */
export type LogoLook = { header: boolean; footer: boolean; tab: boolean };
export const AREA_CARD_STYLES = ["today", "A", "B"] as const;
export type AreaCardStyle = (typeof AREA_CARD_STYLES)[number];

const on = (v: unknown) => v === true || v === "on" || v === "true";

export function logoLook(s: Record<string, unknown>): LogoLook {
  return { header: on(s.siteLogoSkyHeader), footer: on(s.siteLogoSkyFooter), tab: on(s.siteLogoSkyTab) };
}

export function areaCardStyle(s: Record<string, unknown>): AreaCardStyle {
  const v = String(s.siteAreaCardStyle ?? "today");
  return (AREA_CARD_STYLES as readonly string[]).includes(v) ? (v as AreaCardStyle) : "today";
}

/** The card classes for each style (today's is ServiceAreaC's own). */
export const AREA_CARD_CLASS: Record<Exclude<AreaCardStyle, "today">, string> = {
  A: "flex flex-col rounded-[2rem] border-2 border-hu-deep/10 bg-white p-5 shadow-[0_14px_36px_rgba(18,61,115,0.14)] sm:p-8",
  B: "flex flex-col rounded-[2rem] border-2 border-hu-deep/15 border-t-[6px] border-t-hu-yellow bg-white p-5 sm:p-8",
};

/** The browser tab icon on light blue (made from the logo; public/brand). */
export const TAB_LOGO_SKY = { icon: "/brand/tab-logo-sky-64.png", apple: "/brand/tab-logo-sky-180.png" };
