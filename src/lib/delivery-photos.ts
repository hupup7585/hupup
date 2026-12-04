import { todayISO } from "@/lib/dates";
import { desc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db, schema } from "@/lib/db";
import { config } from "@/lib/config";
import { sendEmail } from "@/lib/notify";
import { PHOTO_MAX_BYTES, R2_STOP_BYTES, R2_WARN_BYTES, r2Put, r2Used } from "@/lib/r2";

/** Delivery and pickup photos (Abraham, Nov 15, 2026). JPEG, PNG or WebP; the phone shrinks them before upload. */
export function photoKind(head: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return "image/png";
  if (head.length >= 12 && String.fromCharCode(...head.slice(0, 4)) === "RIFF" && String.fromCharCode(...head.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

/** New plan CR-12-9 (photoTypesOn, Off): what a photo shows. */
export const PHOTO_TYPES = { setup: "Setup", condition: "Condition", damage: "Damage", other: "Other" } as const;
export type PhotoType = keyof typeof PHOTO_TYPES;
export const photoTypeOf = (v: unknown): PhotoType | null => (typeof v === "string" && Object.hasOwn(PHOTO_TYPES, v) ? (v as PhotoType) : null);
const UPLOAD_ID = /^[A-Za-z0-9_-]{8,80}$/;

/*
 * Main proof CR-B105 / ED-18 (Driver App p4 §10: "retry without duplicates"), kept on the same switch as the photo
 * type (photoTypesOn, Off to start = today: the upload id is not read or saved). On: a photo may carry the phone's own
 * upload id (migration 0192); the same upload id sent again (bad signal) returns the photo already saved and stores
 * nothing twice.
 */
export async function saveDeliveryPhoto(orderId: number, stop: "delivery" | "pickup", data: Uint8Array, by: { userId: number | null; name: string | null }, photoType: PhotoType | null = null, opts: { clientUploadId?: unknown } = {}) {
  let clientUploadId: string | null = null;
  if (opts.clientUploadId !== undefined && opts.clientUploadId !== null && opts.clientUploadId !== "") {
    const s = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    if (s.photoTypesOn === true) {
      if (typeof opts.clientUploadId !== "string" || !UPLOAD_ID.test(opts.clientUploadId)) throw new Error("Upload id: 8 to 80 letters, numbers, - or _.");
      clientUploadId = opts.clientUploadId;
      // a retry of an upload already saved: the same photo back, nothing stored twice
      const [same] = await db.select().from(schema.deliveryPhotos).where(eq(schema.deliveryPhotos.clientUploadId, clientUploadId)).limit(1);
      if (same) {
        if (same.orderId !== orderId || same.stop !== stop) throw new Error("That upload id belongs to another stop.");
        return same;
      }
    }
  }
  if (!data.length || data.length > PHOTO_MAX_BYTES) throw new Error("Keep each photo under 4 MB.");
  const kind = photoKind(data.subarray(0, 16));
  if (!kind) throw new Error("That file isn't a photo (JPEG, PNG or WebP).");
  const used = await r2Used();
  if (used + data.length > R2_STOP_BYTES) throw new Error("Photo storage is almost at the free limit, so new photos are paused. The Owner was told.");
  const ext = kind === "image/jpeg" ? "jpg" : kind === "image/png" ? "png" : "webp";
  const key = `orders/${orderId}/${stop}/${todayISO()}-${randomUUID()}.${ext}`;
  await r2Put(key, data, kind);
  let row: typeof schema.deliveryPhotos.$inferSelect;
  try {
    [row] = await db
      .insert(schema.deliveryPhotos)
      .values({ orderId, stop, storageKey: key, contentType: kind, sizeBytes: data.length, takenBy: by.userId, takenByName: by.name, photoType, ...(clientUploadId ? { clientUploadId } : {}) })
      .returning();
  } catch (e) {
    // two copies of one upload at the same moment: the database keeps one; the second gets the first back
    const x = e as { code?: string; cause?: { code?: string } };
    if (!clientUploadId || (x.code ?? x.cause?.code) !== "23505") throw e;
    const [same] = await db.select().from(schema.deliveryPhotos).where(eq(schema.deliveryPhotos.clientUploadId, clientUploadId)).limit(1);
    if (!same) throw e;
    return same;
  }
  // A warning before anything could cost money: once, when the total first passes 8 GB
  if (used < R2_WARN_BYTES && used + data.length >= R2_WARN_BYTES && config.adminEmail())
    await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("photo_storage", config.adminEmail(), "Hup Up Attractions: photo storage at 8 GB", `Delivery photos now use 8 GB of the free 10 GB in Cloudflare R2. New photos stop at 9 GB, so nothing is ever charged. Please tell Claude what to do with older photos.\n\n${config.baseUrl()}/admin/deliveries`).catch(() => null);
  return row;
}

export async function photosFor(orderId: number) {
  return db.select().from(schema.deliveryPhotos).where(eq(schema.deliveryPhotos.orderId, orderId)).orderBy(desc(schema.deliveryPhotos.createdAt));
}
