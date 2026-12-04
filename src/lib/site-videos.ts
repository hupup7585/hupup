/**
 * Coverage item A218 (Complete Rental System, Appendix A p31: videos per item), built as a switch (Abraham, Dec 3,
 * 2026, 2:52 PM). Off by default ("siteItemVideosOn"): item pages show photos only, as today.
 * On: an item page shows the video the Owner listed for it ("siteItemVideos", one "item name | video link" per line).
 * Free: the video stays on YouTube or Vimeo (no storage); YouTube plays from its privacy-enhanced address
 * (youtube-nocookie.com), and nothing loads until the page is opened. No new words: the player is named by the item.
 */
export type ItemVideo = { item: string; embed: string };

const on = (v: unknown) => v === true || v === "true" || v === "on";

/** The embed address for a YouTube or Vimeo link, or null. */
export function videoEmbed(link: string): string | null {
  let u: URL;
  try {
    u = new URL(link.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^www\.|^m\./, "");
  let id: string | null = null;
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id = u.pathname === "/watch" ? u.searchParams.get("v") : (/^\/(?:shorts|embed|live)\/([^/]+)/.exec(u.pathname)?.[1] ?? null);
  } else if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0] || null;
  if (id) return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const m = /\/(?:video\/)?(\d{5,12})(?:\/([0-9a-f]{6,20}))?(?:\/|$)/.exec(u.pathname);
    // audit Dec 3: an unlisted Vimeo link (vimeo.com/123456789/abcdef1234 or ?h=) keeps its privacy code, or it will not play
    const h = m?.[2] ?? (/^[0-9a-f]{6,20}$/.test(u.searchParams.get("h") ?? "") ? u.searchParams.get("h") : null);
    return m ? `https://player.vimeo.com/video/${m[1]}${h ? `?h=${h}` : ""}` : null;
  }
  return null;
}

export function parseItemVideos(text: unknown): ItemVideo[] {
  const out: ItemVideo[] = [];
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*(.+?)\s*\|\s*(\S+)\s*$/.exec(line);
    const embed = m && videoEmbed(m[2]);
    if (m && embed) out.push({ item: m[1], embed });
  }
  return out;
}

export function checkItemVideos(text: string): string | null {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim());
  for (const line of lines) {
    const m = /^\s*(.+?)\s*\|\s*(\S+)\s*$/.exec(line);
    if (!m) return "Write one video per line as: item name | YouTube or Vimeo link.";
    if (!videoEmbed(m[2])) return `"${m[1]}": use a YouTube or Vimeo link that starts with https://.`;
  }
  return lines.length > 200 ? "Up to 200 videos." : null;
}

/** The video embed address for one item (by its name, any capitals), or null while Off or none is listed. */
export function itemVideo(s: Record<string, unknown>, itemName: string): string | null {
  if (!on(s.siteItemVideosOn)) return null;
  const n = itemName.trim().toLowerCase();
  return parseItemVideos(s.siteItemVideos).find((v) => v.item.trim().toLowerCase() === n)?.embed ?? null;
}
