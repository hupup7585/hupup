/**
 * The website's menu links (Abraham, Dec 2, 2026, website plan item 67: "header and footer links add, remove,
 * reorder"): one link per line, "Label | address", in the order shown, used by the menu at the top of every page (and
 * the phone menu) and the footer's first column. Today's links are the starting value, so nothing changes until the
 * Owner publishes (R5). The labels are customer words (the Owner's "I approve these exact words").
 *
 * Locked, and said so in Admin (R7): the footer's Privacy Policy, SMS Terms and Text Updates links always stay (the
 * texting approval needs them on every page).
 */
export const NAV_DEFAULT: readonly (readonly [string, string])[] = [
  ["Home", "/#top"],
  ["Our Rentals", "/#rentals"],
  ["How It Works", "/#how-it-works"],
  ["Service Area", "/#service-area"],
  ["Hours", "/#hours"],
  ["Contact Us", "/#contact"],
];
export const NAV_DEFAULT_TEXT = NAV_DEFAULT.map(([l, h]) => `${l} | ${h}`).join("\n");
export const NAV_MAX_LINKS = 8;

function parse(v: string): { label: string; href: string; raw: string }[] {
  return v
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((raw) => {
      const i = raw.lastIndexOf("|");
      return { raw, label: (i === -1 ? raw : raw.slice(0, i)).trim(), href: i === -1 ? "" : raw.slice(i + 1).trim() };
    });
}

/** An address the menu may use: a page or section of this website ("/..."), or a secure outside page ("https://..."). */
export const okHref = (h: string) => /^\/[A-Za-z0-9\-._~/#?=&%]*$/.test(h) || /^https:\/\/[^\s<>"]+$/.test(h);

/** The check for the menu links, in plain words (null = fine). */
export function checkNav(v: string): string | null {
  const ls = parse(v);
  if (!ls.length) return "The menu needs at least one link.";
  if (ls.length > NAV_MAX_LINKS) return `Up to ${NAV_MAX_LINKS} links, so the menu fits on one line on a computer.`;
  for (const l of ls) {
    if (!l.href) return `"${l.raw}": write the name, then | and the address (for example: Our Rentals | /#rentals).`;
    if (!l.label) return `"${l.raw}": the link needs a name before the |.`;
    if (l.label.length > 24) return `"${l.label}": keep each name to 24 characters or fewer.`;
    if (ls.filter((x) => x.href === l.href).length > 1) return `"${l.href}" is used twice: each link needs its own address.`;
    if (!okHref(l.href)) return `"${l.href}": use a page of this website (starting with /, for example /#hours or /privacy) or a secure link starting with https://.`;
  }
  return null;
}

/** The menu links to show: the published list, or today's links when none is set or it is not valid. */
export function navLinks(v: unknown): [string, string][] {
  if (typeof v !== "string" || checkNav(v) !== null) return NAV_DEFAULT.map(([l, h]) => [l, h]);
  return parse(v).map((l) => [l.label, l.href]);
}

/**
 * The menu with the Owner's menu pages added after the published links (website plan item 67; audit Dec 2, 2026):
 * a page already linked is not added twice, and the menu stays at 8 links so it fits on one line (pages past that keep
 * working at their own address and in Google; they are only left out of the menu, as Admin > Website says).
 */
export function withOwnerPages(nav: readonly (readonly [string, string])[], pages: readonly [string, string][]): [string, string][] {
  const out: [string, string][] = nav.map(([l, h]) => [l, h]);
  for (const [l, h] of pages) {
    if (out.length >= NAV_MAX_LINKS) break;
    if (!out.some(([, x]) => x === h)) out.push([l, h]);
  }
  return out;
}
