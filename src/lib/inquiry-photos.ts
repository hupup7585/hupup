/**
 * New plan, future phase (D1 #320: customer file upload), built as a switch (Abraham, Dec 3, 2026, 1:39 PM).
 * Off by default ("siteInquiryPhotosOn"): today's contact form takes no files.
 *
 * On: the contact form may add up to 3 photos (JPEG, PNG or WebP, 4 MB together), for example of the yard. They are
 * kept in the photo storage already in use (Cloudflare R2) under the same free-limit stop as every other upload:
 * new uploads stop at 9 GB of the free 10 GB, so nothing is ever charged. Only signed-in staff who may open Website
 * Inquiries can see them. They are saved only after the inquiry itself is saved (a refused form keeps nothing).
 * The field's words are new customer words: DRAFT until Abraham approves them ("siteInquiryPhotoWords"); without them,
 * or without the photo storage set up, the field never shows on the live site. Client-safe (no server imports).
 */
export type PhotoWords = { label: string; help: string; tooBig: string; notPhoto: string };
export const DRAFT_PHOTO_WORDS: PhotoWords = {
  label: "Photos of the spot (optional)",
  help: "Up to 3 photos, for example of the yard or the room. This helps us pick the right size.",
  tooBig: "Please send at most 3 photos, under 4 MB together.",
  notPhoto: "Please send photos only (JPEG, PNG or WebP).",
};
export const PHOTO_WORD_NAMES = Object.keys(DRAFT_PHOTO_WORDS) as (keyof PhotoWords)[];
export const MAX_PHOTOS = 3;
export const MAX_PHOTO_BYTES_TOTAL = 4 * 1024 * 1024;
export const PHOTO_LINK = "/api/admin/inquiry-photo?k=";
export const PHOTO_KEY = /^inquiries\/\d{1,10}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

const on = (v: unknown) => v === true || v === "true" || v === "on";

export function parsePhotoWords(text: unknown): Partial<PhotoWords> {
  const out: Partial<PhotoWords> = {};
  for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/.exec(line);
    if (m && (PHOTO_WORD_NAMES as string[]).includes(m[1])) out[m[1] as keyof PhotoWords] = m[2];
  }
  return out;
}
export function checkPhotoWords(text: string): string | null {
  const t = String(text ?? "").trim();
  if (!t) return null;
  if (/[<>]/.test(t)) return "Plain words only: no < or > signs.";
  for (const line of t.replace(/\r/g, "").split("\n").filter((l) => l.trim())) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.*)$/.exec(line);
    if (!m || !(PHOTO_WORD_NAMES as string[]).includes(m[1])) return `Write one "name: words" per line. Names: ${PHOTO_WORD_NAMES.join(", ")}.`;
    if (!m[2].trim() || m[2].length > 200) return `"${m[1]}": 1 to 200 characters.`;
  }
  return null;
}

/** The field's words while it may show: null = Off, or (live site) not every line is the Owner's or no photo storage. */
export function inquiryPhotos(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env, storageReady = true): PhotoWords | null {
  if (!on(s.siteInquiryPhotosOn)) return null;
  const own = parsePhotoWords(s.siteInquiryPhotoWords);
  if (env.VERCEL_ENV === "production" && (!storageReady || PHOTO_WORD_NAMES.some((k) => !own[k]))) return null;
  return { ...DRAFT_PHOTO_WORDS, ...own };
}

export function photoType(head: Uint8Array): "jpg" | "png" | "webp" | null {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpg";
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return "png";
  if (head.length >= 12 && String.fromCharCode(...head.slice(0, 4)) === "RIFF" && String.fromCharCode(...head.slice(8, 12)) === "WEBP") return "webp";
  return null;
}
export const PHOTO_CONTENT_TYPE = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;

/** Checks the chosen files before anything is saved: the photos to keep, or the customer's error words. */
export function checkPhotos(files: { size: number; head: Uint8Array }[], w: PhotoWords): { ok: true; types: ("jpg" | "png" | "webp")[] } | { ok: false; error: string } {
  const real = files.filter((f) => f.size > 0);
  if (real.length > MAX_PHOTOS || real.reduce((n, f) => n + f.size, 0) > MAX_PHOTO_BYTES_TOTAL) return { ok: false, error: w.tooBig };
  const types = real.map((f) => photoType(f.head));
  if (types.some((t) => !t)) return { ok: false, error: w.notPhoto };
  return { ok: true, types: types as ("jpg" | "png" | "webp")[] };
}

/** The staff links in a message (one "Photo: <link>" line each), for Website Inquiries. */
export function photoKeysIn(message: string | null | undefined): string[] {
  const out: string[] = [];
  for (const line of String(message ?? "").split("\n")) {
    const i = line.indexOf(PHOTO_LINK);
    if (line.startsWith("Photo: ") && i >= 0) {
      const k = decodeURIComponent(line.slice(i + PHOTO_LINK.length).trim());
      if (PHOTO_KEY.test(k)) out.push(k);
    }
  }
  return out;
}
