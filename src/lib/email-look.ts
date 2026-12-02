/**
 * General Settings > Email look (new plan item 38, Abraham, Dec 2, 2026): the colors, the logo and the text size of
 * every email. Empty = exactly today's look (Abraham, Nov 17 and Nov 24, 2026). The business name in the header, the
 * signature (its own section) and the promotional-email footer (the law) are not set here.
 */
export const EMAIL_LOOK_KEY = "emailLook";

export type EmailLook = {
  /** the business name, links and the bottom line */
  navy: string;
  /** the button behind "View the catalog" and other buttons */
  button: string;
  /** the line under the logo */
  topLine: string;
  /** the background around the email */
  page: string;
  logoOn: boolean;
  /** shown width of the logo in pixels */
  logoWidth: number;
  /** the message text size in pixels */
  fontSize: number;
};

export const EMAIL_LOOK_DEFAULT: EmailLook = { navy: "#123D73", button: "#8CCBFF", topLine: "#FFD84D", page: "#F4F7FB", logoOn: true, logoWidth: 140, fontSize: 16 };

export const LOOK_LIMITS = { logoWidth: { min: 80, max: 200 }, fontSize: { min: 14, max: 20 } } as const;
export const LOOK_COLORS: { key: "navy" | "button" | "topLine" | "page"; label: string; help: string }[] = [
  { key: "navy", label: "Main Color", help: "The business name, links and the line at the very bottom." },
  { key: "button", label: "Button Color", help: "The button inside an email (for example View the Catalog). The button text stays in the main color." },
  { key: "topLine", label: "Line Under the Logo", help: "The thin line between the logo and the message." },
  { key: "page", label: "Background Around the Email", help: "The color around the white box; keep it light." },
];

const HEX = /^#[0-9a-f]{6}$/i;

/** Brightness 0..1, to keep the white email readable (no dark background, no light main color). */
function lightness(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export function parseEmailLook(raw: string): { ok: true; value: EmailLook } | { ok: false; error: string } {
  if (!raw.trim()) return { ok: true, value: { ...EMAIL_LOOK_DEFAULT } };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { ok: false, error: "The email look could not be read." };
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, error: "The email look could not be read." };
  const o = v as Record<string, unknown>;
  const out: EmailLook = { ...EMAIL_LOOK_DEFAULT };
  for (const c of LOOK_COLORS) {
    if (o[c.key] === undefined) continue;
    const s = String(o[c.key]).trim();
    if (!HEX.test(s)) return { ok: false, error: `${c.label}: use a color like #123D73.` };
    out[c.key] = s.toUpperCase();
  }
  if (lightness(out.navy) > 0.6) return { ok: false, error: "Main Color: too light to read on the white email. Choose a darker color." };
  if (lightness(out.page) < 0.75) return { ok: false, error: "Background Around the Email: too dark. Choose a light color." };
  if (o.logoOn !== undefined) {
    if (typeof o.logoOn !== "boolean") return { ok: false, error: "Logo: on or off." };
    out.logoOn = o.logoOn;
  }
  for (const k of ["logoWidth", "fontSize"] as const) {
    if (o[k] === undefined) continue;
    const n = Number(o[k]);
    const lim = LOOK_LIMITS[k];
    if (!Number.isInteger(n) || n < lim.min || n > lim.max) return { ok: false, error: `${k === "logoWidth" ? "Logo size" : "Text size"}: a whole number from ${lim.min} to ${lim.max}.` };
    out[k] = n;
  }
  return { ok: true, value: out };
}

export const checkEmailLookSetting = (raw: string) => {
  const r = parseEmailLook(raw);
  return r.ok ? null : r.error;
};

/** The saved look, or today's look when it is empty or cannot be read. */
export function emailLookOf(raw: string | null | undefined): EmailLook {
  const r = parseEmailLook(raw ?? "");
  return r.ok ? r.value : { ...EMAIL_LOOK_DEFAULT };
}
