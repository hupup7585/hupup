/**
 * New plan, future phase built as switches (Abraham, Dec 3, 2026, 1:39 PM; D1 #711-733): the announcement as a popup,
 * and a small "Text us / Call us" button that stays in the corner of every page (the free version of a chat popup: it
 * opens the phone's own text or call screen; no chat service, no cost, nothing saved).
 *
 * - "siteAnnouncementStyle": banner (today) or popup. The popup shows the same announcement once per visit, with a
 *   close button; closing it keeps it closed for that visit only (no cookie).
 * - "siteContactButtonOn": the corner button, Off (today).
 * - Their words (close, text, call) are new customer words: DRAFT until Abraham approves them in "siteWidgetWords",
 *   so on the live site the popup falls back to today's banner and the corner button does not show until then.
 */
export type WidgetWords = { close: string; text: string; call: string };
export const DRAFT_WIDGET_WORDS: WidgetWords = { close: "Close", text: "Text us", call: "Call us" };
export const WIDGET_WORD_NAMES = Object.keys(DRAFT_WIDGET_WORDS) as (keyof WidgetWords)[];
export const ANNOUNCEMENT_STYLES = ["banner", "popup"] as const;

const on = (v: unknown) => v === true || v === "true" || v === "on";

export function parseWidgetWords(text: unknown): Partial<WidgetWords> {
  const out: Partial<WidgetWords> = {};
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([a-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && (WIDGET_WORD_NAMES as string[]).includes(m[1])) out[m[1] as keyof WidgetWords] = m[2];
  }
  return out;
}
export function checkWidgetWords(text: string): string | null {
  const t = String(text ?? "").trim();
  if (!t) return null;
  for (const line of t.replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const m = /^\s*([a-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (!m || !(WIDGET_WORD_NAMES as string[]).includes(m[1])) return `Write one "name: words" per line. Names: ${WIDGET_WORD_NAMES.join(", ")}.`;
    if (m[2].length > 30) return `"${m[1]}": keep it to 30 characters.`;
    if (/[<>]/.test(m[2])) return "Plain words only: no < or > signs.";
  }
  return null;
}

/** The words while they may show: on the live site only the Owner's own words (all three); elsewhere the drafts fill gaps. */
export function widgetWords(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): WidgetWords | null {
  const own = parseWidgetWords(s.siteWidgetWords);
  if (env.VERCEL_ENV === "production" && WIDGET_WORD_NAMES.some((k) => !own[k])) return null;
  return { ...DRAFT_WIDGET_WORDS, ...own };
}

/** "popup" only when chosen and its words may show; otherwise today's banner. */
export function announcementStyle(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): "banner" | "popup" {
  return s.siteAnnouncementStyle === "popup" && widgetWords(s, env) ? "popup" : "banner";
}

/** The corner button's words while it shows; null = no button (Off, today). */
export function contactButton(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): WidgetWords | null {
  return on(s.siteContactButtonOn) ? widgetWords(s, env) : null;
}
