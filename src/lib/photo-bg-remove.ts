/**
 * Coverage A219 (Complete Rental System, Appendix A p31: photo background removal), a MONEY item built ready behind a
 * switch (Abraham, Dec 3, 2026, 2:52 PM). Off by default ("catalogPhotoBgRemoveOn"); no account is opened.
 *
 * Cost (remove.bg/pricing, Dec 3, 2026): one credit per photo; plans start at about $9 a month for 40 photos, or
 * one-time credit packs. Needs Abraham's yes and his own remove.bg account. The account's key is kept only in Vercel
 * (REMOVE_BG_API_KEY), never in Admin or the database.
 *
 * On, with the key set: an item or category photo uploaded in the Catalog is sent to remove.bg and the photo without
 * its background (a PNG) is kept instead. If remove.bg refuses, is down, or the result is too big, the original photo
 * is kept and the Owner is told. Nothing else changes.
 */
export const BG_REMOVE_COST = "remove.bg: about $9 a month for 40 photos (one credit per photo), or one-time credit packs.";
export const BG_REMOVE_URL = "https://api.remove.bg/v1.0/removebg";

const on = (v: unknown) => v === true || v === "true" || v === "on";

/** Ready to run: switch on and a key in Vercel. */
export function bgRemoveReady(s: Record<string, unknown>, env: Record<string, string | undefined> = process.env): boolean {
  return on(s.catalogPhotoBgRemoveOn) && Boolean(String(env.REMOVE_BG_API_KEY ?? "").trim());
}

/** The photo without its background, or null (the original is then kept). Never throws. */
export async function removeBackground(
  data: Uint8Array,
  contentType: string,
  opts: { env?: Record<string, string | undefined>; fetcher?: typeof fetch; maxBytes?: number } = {},
): Promise<{ data: Uint8Array; type: "image/png" } | null> {
  const key = String((opts.env ?? process.env).REMOVE_BG_API_KEY ?? "").trim();
  if (!key) return null;
  try {
    const form = new FormData();
    form.set("image_file", new Blob([new Uint8Array(data)], { type: contentType }), "photo");
    form.set("size", "auto");
    form.set("format", "png");
    const r = await (opts.fetcher ?? fetch)(BG_REMOVE_URL, { method: "POST", headers: { "X-Api-Key": key }, body: form, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) return null;
    const out = new Uint8Array(await r.arrayBuffer());
    const png = out.length > 8 && out[0] === 0x89 && out[1] === 0x50 && out[2] === 0x4e && out[3] === 0x47;
    if (!png || out.length > (opts.maxBytes ?? 4 * 1024 * 1024)) return null;
    return { data: out, type: "image/png" };
  } catch {
    return null;
  }
}
