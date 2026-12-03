/**
 * Decided items, website section (Hark for Abraham, Dec 2, 2026, 10:57 PM ET): each decision stays exactly as set, on
 * and the default; every listed alternative is a switchable Admin option, default off. Look alternatives are CSS added
 * to the website's color style (every website page carries it); the rest are read where they apply.
 *
 *  W1 seasonal theme by dates: the option rules (option-layers.ts) on Business details: the brand colors.
 *  W2 icon set: siteIconStyle (regular = today, bold, thin). Photos section: sitePhotosOn + sitePhotos.
 *  W3 logo size: siteLogoSizePct (100 = today). Logo background and upload: WB-38 and WB-51.
 *  W4 per-page titles and descriptions: the existing page title settings.
 *  W7 Middletown: siteShowMiddletown (off = never shown, the standing rule). Town list: Service Area: nearby towns.
 *  W8 layouts: siteAreaLayout (grid = today, list), siteNavLayout (even = today, left).
 *  W9 hours: siteHoursHidden (none = today), siteMotzeiLineOn (off = today, Mutze Shabbos customer service closed).
 *  W11 catalog look: siteCatalogPreset (today, compact, bright).
 *  W13 error page words: siteErrorHeadingOwn, siteErrorTextOwn (empty = Abraham's words; the page-not-found page only,
 *      the crash page keeps his words because it must show with the database down).
 *  W14 delivery text from Admin prices: siteDeliveryTextAuto (off = today's words).
 *  W16 grey line per place: greyLineHome, greyLineTextAlerts, greyLinePay (short = today, long).
 *  W17 sample number: siteSamplePhoneOn (on = today).
 *  W20 confirmation text on every re-join: signupConfirmEveryJoin (off = first time ever only, today).
 *  W23 old catalog links: catalogOldLinkMode (current = today, notice).
 *  W25 pickup: sitePickupOn, sitePickupAddress, sitePickupTimes, sitePickupOffItems (W-07 booking preview).
 *  W26 website checkout closes earlier: websiteCloseEarlyMinutes (0 = today).
 *  W27 Terms checkbox: already built (the pay page asks for the ticked box whenever the Terms are on).
 *  W29 catalog line: siteCatalogLineMode (mailto = today, form).
 */
export const LONG_GREY_LINE = "Message and data rates may apply. Reply STOP to stop, or HELP for help."; // Abraham, Nov 26, 2026, 01:36 (A)

const pick = <T extends string>(v: unknown, list: readonly T[], d: T): T => ((list as readonly string[]).includes(String(v)) ? (String(v) as T) : d);
const on = (v: unknown) => v === true || v === "on" || v === "true";

export const ICON_STYLES = ["regular", "bold", "thin"] as const;
/** New plan, document difference 4 (D1 p10: simple black-and-white icons): color (today) or black and white. */
export const ICON_COLORS = ["color", "mono"] as const;
export const AREA_LAYOUTS = ["grid", "list"] as const;
export const NAV_LAYOUTS = ["even", "left"] as const;
export const CATALOG_PRESETS = ["today", "compact", "bright"] as const;
export const GREY_LINES = ["short", "long"] as const;

export type DecidedLook = {
  iconStyle: (typeof ICON_STYLES)[number];
  iconColor?: (typeof ICON_COLORS)[number];
  logoPct: number;
  areaLayout: (typeof AREA_LAYOUTS)[number];
  navLayout: (typeof NAV_LAYOUTS)[number];
  catalogPreset: (typeof CATALOG_PRESETS)[number];
};

export function decidedLook(s: Record<string, unknown>): DecidedLook {
  const pct = Math.round(Number(s.siteLogoSizePct ?? 100));
  return {
    iconStyle: pick(s.siteIconStyle, ICON_STYLES, "regular"),
    iconColor: pick(s.siteIconColor, ICON_COLORS, "color"),
    logoPct: Number.isFinite(pct) && pct >= 60 && pct <= 160 ? pct : 100,
    areaLayout: pick(s.siteAreaLayout, AREA_LAYOUTS, "grid"),
    navLayout: pick(s.siteNavLayout, NAV_LAYOUTS, "even"),
    catalogPreset: pick(s.siteCatalogPreset, CATALOG_PRESETS, "today"),
  };
}

/** The extra website CSS for the chosen look; empty = today (nothing added). */
export function decidedCss(l: DecidedLook): string {
  const css: string[] = [];
  if (l.iconStyle !== "regular") css.push(`svg.lucide{stroke-width:${l.iconStyle === "bold" ? 2.75 : 1.5}}`);
  if (l.iconColor === "mono") css.push(`[data-icon-tile]{background:#FFFFFF!important;color:#111111!important;border-color:#111111!important}`);
  if (l.logoPct !== 100) css.push(`[data-logo-white] img,[data-logo-sky] img{zoom:${(l.logoPct / 100).toFixed(2)}}`);
  if (l.navLayout === "left") css.push(`nav[aria-label="Main"]{justify-content:flex-start;gap:1.75rem}`);
  if (l.areaLayout === "list") css.push(`[data-town-grid]{grid-template-columns:minmax(0,1fr)!important;grid-auto-rows:auto}`);
  if (l.catalogPreset === "compact") css.push(`[data-catalog-card]{padding:1rem!important;margin-top:1.25rem!important}`);
  if (l.catalogPreset === "bright") css.push(`[data-catalog-card]{background:#FFF6CC!important;border-color:#FFD84D!important;border-width:2px!important}`);
  return css.join("\n");
}

/** W7: the towns shown; Middletown only when the Owner turned it on (the standing rule: never shown). */
export function townsShown(towns0: readonly string[], s: Record<string, unknown>): readonly string[] {
  // new plan P1-13: never an area marked not served; also one half of a line like "Monroe and Harriman" (audit Dec 3)
  const towns = towns0
    .map((t) => t.split(" and ").map((x) => x.trim()).filter((x) => x && !isUnsupported(x, s)).join(" and "))
    .filter((t) => t && !isUnsupported(t, s));
  // CLAUDE.md: Middletown is never shown, also when an older saved town list still has it (deep check 12:50 PM ET):
  // switch Off = left out (also from a line like "Monroe and Middletown"); On = shown once.
  const without = towns.map((t) => t.split(" and ").map((x) => x.trim()).filter((x) => !/\bmiddletown\b/i.test(x)).join(" and ")).filter(Boolean);
  if (!on(s.siteShowMiddletown)) return without;
  return towns.some((t) => /\bmiddletown\b/i.test(t)) ? towns : [...towns, "Middletown"];
}

/** W9: the hours lines, without the ones the Owner hid (by the name before the colon). */
export function hoursShown(lines: string[], s: Record<string, unknown>): string[] {
  const hidden = String(s.siteHoursHidden ?? "").split(/\n|,/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  return hidden.length ? lines.filter((l) => !hidden.includes(l.slice(0, l.indexOf(": ")).trim().toLowerCase())) : lines;
}
export const csHidden = (s: Record<string, unknown>) => String(s.siteHoursHidden ?? "").split(/\n|,/).some((x) => x.trim().toLowerCase() === "customer service");

/** W9: the Mutze Shabbos customer service line (Nov 6 format), only when the Owner turned it on. */
export function mutzeLine(s: Record<string, unknown>, at = new Date()): string | null {
  if (!on(s.siteMotzeiLineOn)) return null;
  const summer = isDst(at);
  const close = String(summer ? s.hoursMotzeiCloseSummer ?? "00:00" : s.hoursMotzeiCloseWinter ?? "23:00");
  return `Mutze Shabbos: 2 hours after Shabbos - ${clock(close)}`;
}
function clock(hm: string): string {
  const [h, m] = hm.split(":").map(Number);
  if (!Number.isFinite(h)) return hm;
  const ap = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m || 0).padStart(2, "0")} ${ap}`;
}
function isDst(at: Date): boolean {
  const jan = new Date(Date.UTC(at.getUTCFullYear(), 0, 1));
  const off = (d: Date) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" }).formatToParts(d).find((p) => p.type === "timeZoneName")?.value.replace("GMT", "") || 0);
  return off(at) > off(jan);
}

/** W16: the grey line for one place (short = today's "Message and data rates may apply."). */
export function greyLineFor(place: "home" | "textAlerts" | "pay", s: Record<string, unknown>, short: string): string {
  const key = place === "home" ? "greyLineHome" : place === "textAlerts" ? "greyLineTextAlerts" : "greyLinePay";
  return pick(s[key], GREY_LINES, "short") === "long" ? LONG_GREY_LINE : short;
}

/** W17: the light grey sample number in the sign-up box (on = today). */
export const samplePhoneOn = (s: Record<string, unknown>) => s.siteSamplePhoneOn !== false && s.siteSamplePhoneOn !== "off" && s.siteSamplePhoneOn !== "false";

/** W29: the catalog line (mailto = today); form = only the catalog card's email form, when the card is shown. */
export const catalogLineMode = (s: Record<string, unknown>) => pick(s.siteCatalogLineMode, ["mailto", "form"] as const, "mailto");

/** W13: the page-not-found words (empty = Abraham's words). */
export function errorWords(s: Record<string, unknown>): { heading: string | null; text: string | null } {
  const h = String(s.siteErrorHeadingOwn ?? "").trim();
  const t = String(s.siteErrorTextOwn ?? "").trim();
  return { heading: h || null, text: t || null };
}

/** W26: minutes the website checkout and payment link close before the usual time (0 = today). */
export function closeEarlyMinutes(s: Record<string, unknown>): number {
  const n = Math.round(Number(s.websiteCloseEarlyMinutes ?? 0));
  return Number.isFinite(n) && n > 0 && n <= 240 ? n : 0;
}

/** W23: an old catalog link (current = opens the current catalog, today; notice = a notice and the new link). */
export const catalogOldLinkMode = (s: Record<string, unknown>) => pick(s.catalogOldLinkMode, ["current", "notice"] as const, "current");

/** W20: the sign-up confirmation text on every re-join (off = the first time ever only, today). */
export const confirmEveryJoin = (s: Record<string, unknown>) => on(s.signupConfirmEveryJoin);

/** W25: customer pickup in website checkout (off = today). */
export function pickupOptions(s: Record<string, unknown>): { on: boolean; address: string; times: string; offItems: number[] } {
  const locked = s.sitePhase1Lock === true || s.sitePhase1Lock === "on" || s.sitePhase1Lock === "true"; // NP-W09: the Phase 1 lock
  return {
    on: on(s.sitePickupOn) && !locked,
    address: String(s.sitePickupAddress ?? "").trim(),
    times: String(s.sitePickupTimes ?? "").trim(),
    offItems: String(s.sitePickupOffItems ?? "").split(/[\s,]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0),
  };
}

/**
 * New plan P1-13 (Website-First p4 E; Dec 3, 2026): areas the Owner marks as not served are never shown or promised
 * (Service Area towns, town pages, the sitemap), and an optional ZIP code list under the towns. Both empty = today.
 * The ZIP line's label is a DRAFT ("ZIP codes we serve") until the Owner saves his own; the live site shows the ZIP
 * line only with his label.
 */
export const DRAFT_ZIP_LABEL = "ZIP codes we serve";
const listOf = (v: unknown) => String(v ?? "").split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
export const unsupportedAreas = (s: Record<string, unknown>): string[] => listOf(s.siteAreaUnsupported);
export function isUnsupported(name: string, s: Record<string, unknown>): boolean {
  const n = name.trim().toLowerCase();
  return unsupportedAreas(s).some((u) => u.toLowerCase() === n);
}
export function zipLine(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): { label: string; zips: string[] } | null {
  const zips = listOf(s.siteAreaZips);
  if (!zips.length) return null;
  const own = String(s.siteAreaZipLabel ?? "").trim();
  if (!own && env.VERCEL_ENV === "production") return null;
  return { label: own || DRAFT_ZIP_LABEL, zips };
}
export function checkZips(v: string): string | null {
  const zips = listOf(v);
  if (zips.length > 80) return "Up to 80 ZIP codes.";
  const bad = zips.find((z) => !/^\d{5}$/.test(z));
  return bad ? `"${bad}" is not a 5-digit ZIP code.` : null;
}
