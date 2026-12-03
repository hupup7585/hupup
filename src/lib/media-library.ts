/**
 * New plan P1-16 (Website-First p5 3.3; Dec 3, 2026): the website media library. Off by default (siteMediaLibraryOn):
 * Admin > Website shows the photos as today. On: each picture shows its title, type, size, width and height, upload
 * date and where it is used (home page photos, the uploaded logo, your own pages). Pictures are never deleted:
 * Remove takes a photo off the home page and the library marks it Archived; the stored file stays, so a page that
 * uses it still shows it. The details are kept in siteMediaDetails, written by Upload Photo, one per line:
 *     address | type | bytes | width x height | upload date | title
 */
export type MediaDetail = { url: string; type: string; bytes: number; width: number | null; height: number | null; uploaded: string; title: string };
export type MediaUse = "home" | "logo" | `page:${string}`;

/** Width and height from a PNG, JPEG or WebP header; null when it cannot be read. */
export function pictureSize(d: Uint8Array): { width: number; height: number } | null {
  const u32 = (i: number) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
  const u16 = (i: number) => (d[i] << 8) | d[i + 1];
  const le16 = (i: number) => d[i] | (d[i + 1] << 8);
  const le24 = (i: number) => d[i] | (d[i + 1] << 8) | (d[i + 2] << 16);
  if (d.length >= 24 && d[0] === 0x89 && d[1] === 0x50) return { width: u32(16), height: u32(20) };
  if (d.length >= 4 && d[0] === 0xff && d[1] === 0xd8) {
    let i = 2;
    while (i + 9 < d.length) {
      if (d[i] !== 0xff) return null;
      const m = d[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: u16(i + 5), width: u16(i + 7) };
      i += 2 + u16(i + 2);
    }
    return null;
  }
  if (d.length >= 30 && String.fromCharCode(...d.slice(0, 4)) === "RIFF" && String.fromCharCode(...d.slice(8, 12)) === "WEBP") {
    const kind = String.fromCharCode(...d.slice(12, 16));
    if (kind === "VP8X") return { width: le24(24) + 1, height: le24(27) + 1 };
    if (kind === "VP8 ") return { width: le16(26) & 0x3fff, height: le16(28) & 0x3fff };
    if (kind === "VP8L") {
      const b = d[21] | (d[22] << 8) | (d[23] << 16) | (d[24] << 24);
      return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
    }
  }
  return null;
}

export function mediaLine(m: MediaDetail): string {
  const clean = (t: string) => t.replace(/[|\n\r<>]/g, " ").trim();
  return `${m.url} | ${m.type} | ${m.bytes} | ${m.width && m.height ? `${m.width}x${m.height}` : "-"} | ${m.uploaded} | ${clean(m.title)}`;
}

export function parseMediaDetails(v: unknown): MediaDetail[] {
  return String(v ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.split("|").map((x) => x.trim()))
    .filter((p) => p.length === 6 && p[0].startsWith("/api/catalog-photo/") && /^\d+$/.test(p[2]))
    .map(([url, type, bytes, wh, uploaded, title]) => {
      const m = /^(\d+)x(\d+)$/.exec(wh);
      return { url, type, bytes: Number(bytes), width: m ? Number(m[1]) : null, height: m ? Number(m[2]) : null, uploaded, title };
    });
}

export function checkMediaDetails(v: string): string | null {
  const lines = String(v ?? "").replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (lines.length > 500) return "Up to 500 pictures.";
  if (/[<>]/.test(v)) return "Plain words only: no < or > signs.";
  return parseMediaDetails(v).length === lines.length ? null : "Each line is filled in by Upload Photo at Admin > Website (address | type | bytes | width x height | date | title).";
}

/** Where a picture is used now. */
export function mediaUses(url: string, s: Record<string, unknown>): MediaUse[] {
  const out: MediaUse[] = [];
  const homeLines = String(s.sitePhotos ?? "").split("\n").map((l) => l.split("|")[0].trim());
  if (homeLines.includes(url)) out.push("home");
  if (String(s.siteLogoUploaded ?? "").trim() === url) out.push("logo");
  for (const b of String(s.sitePages ?? "").replace(/\r/g, "").split(/\n\s*---\s*\n/)) {
    if (b.includes(url)) out.push(`page:${b.trim().split("|")[0].trim()}`);
  }
  return out;
}

export const mediaLibraryOn = (s: Record<string, unknown>) => s.siteMediaLibraryOn === true || s.siteMediaLibraryOn === "on" || s.siteMediaLibraryOn === "true";

/** The library rows: every picture with details, newest first, with its uses and whether it is archived. */
export function mediaLibrary(s: Record<string, unknown>): (MediaDetail & { uses: MediaUse[]; archived: boolean })[] {
  return parseMediaDetails(s.siteMediaDetails)
    .map((m) => {
      const uses = mediaUses(m.url, s);
      return { ...m, uses, archived: !uses.includes("home") && !uses.includes("logo") };
    })
    .reverse();
}

export const sizeText = (bytes: number) => (bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

export const typeText = (t: string) => ({ "image/jpeg": "JPG", "image/png": "PNG", "image/webp": "WebP" })[t] ?? t;
