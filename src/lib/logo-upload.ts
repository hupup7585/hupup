/**
 * WB-51 (deep check website, Dec 2, 2026): the website logo by link (today), by upload, or both.
 *  - url (today): the logo link field (siteLogoUrl); empty = today's logo.
 *  - upload: a picture the Owner uploads in Admin > Website (kept in the same free storage as the catalog photos);
 *    none uploaded = today's logo.
 *  - both: the uploaded picture when there is one, else the link, else today's logo.
 * Upload limits: a PNG, JPG or WebP picture, at most 1 MB. A picture that cannot be read is refused before storage.
 */
export const LOGO_SOURCES = ["url", "upload", "both"] as const;
export type LogoSource = (typeof LOGO_SOURCES)[number];
export const LOGO_MAX_BYTES = 1_048_576;
export const LOGO_KEY = /^catalog\/logo\/[a-z0-9-]+\.(jpg|png|webp)$/;

export function logoSource(s: Record<string, unknown>): LogoSource {
  const v = String(s.siteLogoSource ?? "url");
  return (LOGO_SOURCES as readonly string[]).includes(v) ? (v as LogoSource) : "url";
}

/** The uploaded logo's address, only when it is one of ours. */
export function uploadedLogo(s: Record<string, unknown>): string | null {
  const v = String(s.siteLogoUploaded ?? "").trim();
  return v.startsWith("/api/catalog-photo/") && LOGO_KEY.test(v.slice("/api/catalog-photo/".length)) ? v : null;
}

/** The logo to show: null = the setting gives none (use today's logo). */
export function chosenLogo(s: Record<string, unknown>, checkUrl: (v: string) => string | null): string | null {
  const mode = logoSource(s);
  const link = String(s.siteLogoUrl ?? "").trim();
  const okLink = link && checkUrl(link) === null ? link : null;
  const up = uploadedLogo(s);
  if (mode === "upload") return up;
  if (mode === "both") return up ?? okLink;
  return okLink;
}

/** Checks an uploaded file: a picture of the right kind and size. Returns the type, or the reason it is refused. */
export async function checkLogoFile(data: Uint8Array): Promise<{ type: string } | { error: string }> {
  if (!data.length) return { error: "Choose a picture to upload." };
  const { photoKind } = await import("@/lib/delivery-photos");
  const type = photoKind(data.subarray(0, 16));
  if (!type) return { error: "That file isn't a picture. Use a PNG, JPG or WebP picture." };
  if (data.length > LOGO_MAX_BYTES) return { error: "Keep the logo under 1 MB." };
  return { type };
}
