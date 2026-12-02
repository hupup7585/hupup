/**
 * The website's brand colors (Abraham, Dec 2, 2026, website plan item 68: "logo, colors (with a preview first)"). One
 * Owner setting, "siteColors", one color per line ("yellow #FFD84D"); today's colors are the start (R5). Shown on the
 * Website preview before publishing; published = the public pages use them.
 *
 * Locked (R7), and said so in Admin: a change is refused when the words would be hard to read (WCAG AA, 4.5 to 1): navy
 * text on white, the light tint, sky blue and yellow; white text on navy; and the softer section labels (navy at 70% on
 * white, 75% on the tint, 85% on sky blue).
 */
export const COLOR_NAMES = ["yellow", "sky", "deep", "tint"] as const;
export type ColorName = (typeof COLOR_NAMES)[number];
export const COLOR_LABELS: Record<ColorName, string> = { yellow: "Yellow (buttons, call band)", sky: "Sky blue (top of the page, Service Area)", deep: "Navy (words, borders)", tint: "Light tint (section backgrounds)" };
export const COLORS_DEFAULT: Record<ColorName, string> = { yellow: "#ffd84d", sky: "#8ccbff", deep: "#123d73", tint: "#eef7ff" };
export const COLORS_DEFAULT_TEXT = COLOR_NAMES.map((n) => `${n} ${COLORS_DEFAULT[n].toUpperCase()}`).join("\n");

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (c: number[]) => {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const mix = (fg: number[], bg: number[], alpha: number) => fg.map((v, i) => Math.round(alpha * v + (1 - alpha) * bg[i]));

function parse(v: string): { map: Partial<Record<string, string>>; bad: string | null } {
  const map: Partial<Record<string, string>> = {};
  for (const raw of v.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean)) {
    const m = raw.match(/^([a-z]+)\s+(#[0-9a-f]{6})$/i);
    if (!m) return { map, bad: `"${raw}": write the color's name and its code, for example: yellow #FFD84D.` };
    map[m[1].toLowerCase()] = m[2].toLowerCase();
  }
  return { map, bad: null };
}

/** The pairs that must stay readable, each with its contrast. */
export function readability(c: Record<ColorName, string>): { pair: string; ratio: number }[] {
  const W = [255, 255, 255];
  const d = rgb(c.deep);
  return [
    { pair: "navy words on white", ratio: contrast(d, W) },
    { pair: "navy words on the light tint", ratio: contrast(d, rgb(c.tint)) },
    { pair: "navy words on sky blue", ratio: contrast(d, rgb(c.sky)) },
    { pair: "navy words on yellow", ratio: contrast(d, rgb(c.yellow)) },
    { pair: "white words on navy", ratio: contrast(W, d) },
    { pair: "section labels on white", ratio: contrast(mix(d, W, 0.7), W) },
    { pair: "section labels on the light tint", ratio: contrast(mix(d, rgb(c.tint), 0.75), rgb(c.tint)) },
    { pair: "section labels on sky blue", ratio: contrast(mix(d, rgb(c.sky), 0.85), rgb(c.sky)) },
  ];
}

/** The check, in plain words (null = fine). */
export function checkColors(v: string): string | null {
  const { map, bad } = parse(v);
  if (bad) return bad;
  const unknown = Object.keys(map).find((k) => !(COLOR_NAMES as readonly string[]).includes(k));
  if (unknown) return `"${unknown}" is not one of the colors: ${COLOR_NAMES.join(", ")}.`;
  const c = { ...COLORS_DEFAULT, ...map } as Record<ColorName, string>;
  const low = readability(c).find((r) => r.ratio < 4.5);
  if (low) return `Hard to read: ${low.pair} would be ${low.ratio.toFixed(2)} to 1 (it needs 4.5 to 1). Choose a darker navy or lighter background.`;
  return null;
}

/** The colors in use: the published ones, or today's when none is set or the value is not valid. */
export function siteColors(v: unknown): Record<ColorName, string> {
  if (typeof v !== "string" || !v.trim() || checkColors(v) !== null) return { ...COLORS_DEFAULT };
  return { ...COLORS_DEFAULT, ...(parse(v).map as Record<ColorName, string>) };
}

/** The style the public pages add when a color was changed ("" when all are today's). */
export function colorsCss(c: Record<ColorName, string>): string {
  const changed = COLOR_NAMES.filter((n) => c[n] !== COLORS_DEFAULT[n]);
  if (!changed.length) return "";
  return `:root{${changed.map((n) => `--color-hu-${n}:${c[n]}`).join(";")}}`;
}

/** The logo setting: blank = today's logo; otherwise a secure link to a picture. */
export function checkLogoUrl(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  if (!/^https:\/\/[^\s<>"]+\.(png|jpe?g|webp|svg)(\?[^\s<>"]*)?$/i.test(t)) return "Use a secure link (https://) to a picture ending in .png, .jpg, .webp or .svg, or leave it empty for today's logo.";
  return null;
}
