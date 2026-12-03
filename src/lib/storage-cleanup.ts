import { and, desc, eq, gt, inArray, like, lt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * OT-11 (deep check, Dec 3, 2026): storage clean-up, DRY RUN ONLY. Shows what a clean-up could remove; nothing is ever
 * deleted here (deleting waits for Abraham's OK: an Owner switch, off, with a typed confirm, never run by Claude).
 *  - Old catalog photos: a photo replaced by a new upload is logged ("catalog.photo_replaced") from now on; the list
 *    shows replaced photos older than the days given that nothing uses any more.
 *  - Raw copies of info@ emails: the original email kept in pieces after it was filed. The filed copy stays; the raw
 *    copy is still read for the Reply-To address, so it cannot go before the Reply-To is saved on the filed copy.
 */
export const PHOTO_REPLACED_ACTION = "catalog.photo_replaced";
const DAY = 86_400_000;

/** Called by the photo upload before the new photo is saved (only when there was an old one). */
export async function logReplacedPhoto(oldUrl: string | null | undefined, where: string): Promise<void> {
  if (!oldUrl || !oldUrl.startsWith("/api/catalog-photo/")) return;
  await db.insert(schema.auditLog).values({ action: PHOTO_REPLACED_ACTION, entityType: "catalog_photo", entityId: where, after: { url: oldUrl } });
}

/** Every catalog photo in use now (items, categories, catalog by text). */
export async function photosInUse(): Promise<Set<string>> {
  const used = new Set<string>();
  for (const r of await db.select({ u: schema.products.imageUrl }).from(schema.products).where(like(schema.products.imageUrl, "/api/catalog-photo/%"))) if (r.u) used.add(r.u);
  for (const r of await db.select({ u: schema.categories.imageUrl }).from(schema.categories).where(like(schema.categories.imageUrl, "/api/catalog-photo/%"))) if (r.u) used.add(r.u);
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  for (const k of ["catalogTextPicture1", "catalogTextPicture2"]) if (s[k]) used.add(String(s[k]));
  const { parseCatalogTextItems } = await import("@/lib/catalog-send");
  for (const i of parseCatalogTextItems(s.catalogTextItems)) used.add(i.photo);
  return used;
}

/** Dry run: replaced catalog photos older than `days` that nothing uses. */
export async function oldPhotoList(days = 30, now = new Date()): Promise<{ url: string; replacedAt: Date }[]> {
  const rows = await db.select({ after: schema.auditLog.after, at: schema.auditLog.createdAt }).from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, PHOTO_REPLACED_ACTION), lt(schema.auditLog.createdAt, new Date(now.getTime() - days * DAY)))).orderBy(desc(schema.auditLog.createdAt));
  const used = await photosInUse();
  const seen = new Set<string>();
  const out: { url: string; replacedAt: Date }[] = [];
  for (const r of rows) {
    const url = String((r.after as { url?: string } | null)?.url ?? "");
    if (!url || used.has(url) || seen.has(url)) continue;
    seen.add(url);
    out.push({ url, replacedAt: r.at });
  }
  return out;
}

/** Dry run: raw copies of filed info@ emails older than `days`, with their size. */
export async function rawCopyList(days = 90, now = new Date()): Promise<{ count: number; bytes: number }> {
  const old = await db.select({ id: schema.inboxRaw.uploadId }).from(schema.inboxRaw).where(and(gt(schema.inboxRaw.emailId, 0), lt(schema.inboxRaw.createdAt, new Date(now.getTime() - days * DAY))));
  if (!old.length) return { count: 0, bytes: 0 };
  const ids = old.map((r) => r.id);
  let bytes = 0;
  for (let i = 0; i < ids.length; i += 500) {
    const [row] = await db.select({ n: sql<string>`coalesce(sum(octet_length(${schema.inboxRawChunks.data})), 0)` }).from(schema.inboxRawChunks).where(inArray(schema.inboxRawChunks.uploadId, ids.slice(i, i + 500)));
    bytes += Number(row?.n ?? 0);
  }
  return { count: ids.length, bytes };
}
