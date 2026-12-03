import { FIXED_PAGE_TITLES, SEO_PAGES } from "@/lib/site-seo";
import { checkPageBlocks, pageBlocks, type PageBlock } from "@/lib/site-page-blocks";

/**
 * The Owner's own website pages (Abraham, Dec 2, 2026, website plan item 67: "add a page (title, text, pictures, in
 * the menu or not), edit, remove, reorder, on/off"). One Admin setting, "sitePages", customer words (the Owner's "I
 * approve these exact words"), with draft, history and undo. Each page is a block; blocks are separated by a line with
 * only ---. A block's first line is
 *     name | Title | on or off | menu or no menu
 * and the lines after it are the page's text (a blank line starts a new paragraph). The order of the blocks is the
 * order in the menu. Empty = no pages (today's website, R5). A page that is on shows at /p/name.
 *
 * Pictures: not yet (R4, "Needs Claude to connect": a picture upload for these pages); the text works now.
 */
export type SitePage = { slug: string; title: string; on: boolean; inMenu: boolean; paragraphs: string[]; blocks: PageBlock[] };

export const SITE_PAGES_MAX = 10;
export const SITE_PAGE_TEXT_MAX = 6000;

function blocks(v: string): string[] {
  return v
    .replace(/\r/g, "")
    .split(/\n\s*---\s*\n|^\s*---\s*\n|\n\s*---\s*$/)
    .map((b) => b.trim())
    .filter(Boolean);
}

function parseBlock(b: string): { head: string[]; text: string } {
  const nl = b.indexOf("\n");
  const first = nl === -1 ? b : b.slice(0, nl);
  return { head: first.split("|").map((x) => x.trim()), text: nl === -1 ? "" : b.slice(nl + 1).trim() };
}

/** The check for the pages, in plain words (null = fine). */
export function checkSitePages(v: string): string | null {
  const bs = blocks(v);
  if (bs.length > SITE_PAGES_MAX) return `Up to ${SITE_PAGES_MAX} pages.`;
  if (/[<>]/.test(v)) return "Plain words only: no < or > signs.";
  if (/\bmiddletown\b/i.test(v)) return "Middletown is served but never shown on the website: please leave it out.";
  const slugs = new Set<string>();
  const titles = new Set<string>([...Object.values(SEO_PAGES).map((p) => p.title.toLowerCase()), ...Object.values(FIXED_PAGE_TITLES).map((t) => t.toLowerCase())]);
  for (const b of bs) {
    const { head, text } = parseBlock(b);
    const [slug = "", title = "", state = "", menu = ""] = head;
    const where = title || slug || head.join(" | ");
    if (head.length !== 4) return `"${where}": the first line is name | Title | on or off | menu or no menu.`;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 40) return `"${slug}": the name is the page's address (/p/name): small letters, numbers and dashes, up to 40.`;
    if (slugs.has(slug)) return `"${slug}" is used by two pages.`;
    slugs.add(slug);
    if (!title || title.length > 60) return `"${slug}": the title is 1 to 60 characters.`;
    const full = `${title} | Hup Up Attractions`.toLowerCase();
    if (titles.has(full)) return `"${title}": each page needs its own title (another page has it).`;
    titles.add(full);
    if (!/^(on|off)$/i.test(state)) return `"${title}": write on or off (third part of the first line).`;
    if (!/^(menu|no menu)$/i.test(menu)) return `"${title}": write menu or no menu (fourth part of the first line).`;
    if (!text) return `"${title}": the page needs its text under the first line.`;
    if (text.length > SITE_PAGE_TEXT_MAX) return `"${title}": keep the text to ${SITE_PAGE_TEXT_MAX} characters or fewer.`;
    const blockErr = checkPageBlocks(text); // deep check W-06: headings, lists, buttons, pictures, FAQ, items
    if (blockErr) return `"${title}": ${blockErr}`;
  }
  return null;
}

/** The Owner's pages (in order); none when nothing is set or the value is not valid. */
export function sitePages(v: unknown): SitePage[] {
  if (typeof v !== "string" || !v.trim() || checkSitePages(v) !== null) return [];
  return blocks(v).map((b) => {
    const { head, text } = parseBlock(b);
    return {
      slug: head[0],
      title: head[1],
      on: head[2].toLowerCase() === "on",
      inMenu: head[3].toLowerCase() === "menu",
      paragraphs: text.split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean),
      blocks: pageBlocks(text),
    };
  });
}

/** The page's description for Google: its first words, up to 155 characters. */
export function pageDescription(p: Pick<SitePage, "paragraphs"> & { blocks?: PageBlock[] }): string {
  // W-06: from the plain paragraphs only (never a button, picture or heading line), as before when there are no blocks
  const plain = p.blocks ? p.blocks.filter((b) => b.kind === "p").map((b) => (b as { text: string }).text) : p.paragraphs;
  const t = (plain.length ? plain : p.paragraphs).join(" ");
  return t.length <= 155 ? t : `${t.slice(0, 152).replace(/\s+\S*$/, "")}...`;
}
