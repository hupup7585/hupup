import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { PHOTO_CONTENT_TYPE, PHOTO_LINK } from "@/lib/inquiry-photos";

/**
 * Saves a saved inquiry's photos (switch siteInquiryPhotosOn) to the photo storage, under the free-limit stop, and adds
 * one "Photo: <staff link>" line per photo to the inquiry's message. Never throws: a photo that cannot be kept leaves
 * a note for staff instead, and the inquiry itself is already saved.
 */
export async function saveInquiryPhotos(
  inquiryId: number,
  photos: { data: Uint8Array; type: "jpg" | "png" | "webp" }[],
  deps: { put?: (key: string, data: Uint8Array, type: string) => Promise<void>; used?: () => Promise<number> } = {},
): Promise<number> {
  if (!photos.length) return 0;
  const r2 = await import("@/lib/r2");
  const put = deps.put ?? r2.r2Put;
  const lines: string[] = [];
  try {
    const total = photos.reduce((n, p) => n + p.data.length, 0);
    if ((await (deps.used ?? r2.r2Used)()) + total > r2.R2_STOP_BYTES) throw new Error("storage at the free limit");
    for (const p of photos) {
      const key = `inquiries/${inquiryId}/${randomUUID()}.${p.type}`;
      await put(key, p.data, PHOTO_CONTENT_TYPE[p.type]);
      lines.push(`Photo: ${PHOTO_LINK}${encodeURIComponent(key)}`);
    }
  } catch {
    lines.push(`(The customer sent ${photos.length} photo${photos.length === 1 ? "" : "s"}; ${lines.length ? "some" : "they"} could not be kept. Please ask for them by text.)`);
  }
  const [row] = await db.select({ message: schema.websiteInquiries.message }).from(schema.websiteInquiries).where(eq(schema.websiteInquiries.id, inquiryId)).limit(1);
  if (!row) return 0;
  const message = [String(row.message ?? "").trim(), lines.join("\n")].filter(Boolean).join("\n\n");
  await db.update(schema.websiteInquiries).set({ message }).where(eq(schema.websiteInquiries.id, inquiryId));
  return lines.filter((l) => l.startsWith("Photo: ")).length;
}
