import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Delivery idea #4 (Abraham's ideas list, approved Dec 4, 2026, 11:05 AM ET: "all options possible ... but turn off"):
 * a damage report at pickup with photos and notes, sent to the Owner. Already built and kept as it is: Report a
 * Problem on a stop (a note, emailed to the Owner by the "delivery_problem" alert with the order's link), the pickup
 * Return Checklist (returnChecklistOn: Damaged or Missing per unit, which reports the problem), the Damage photo type
 * (photoTypesOn) and the problem kinds (problemTypesOn). This adds, all Off (today):
 * - problemAlertPhotos: "off" (today: the alert has the note and the order's link), "links" (links to the stop's
 *   photos, good for 7 days) or "attach" (the photos attached to the Owner's email, up to 5 and 15 MB).
 * - problemAlertPhotoKinds: "all" (the stop's photos) or "damage" (only photos marked Damage; needs photoTypesOn).
 * - problemPhotoRequired: a problem report (Report a Problem, or a unit marked Damaged at pickup) needs a photo of that
 *   stop first (of the kinds above). A Missing unit never needs one.
 * Internal only (to the Owner): no customer words. Free (R2 storage already used for the photos).
 */
type St = Record<string, unknown>;
export const MAX_ALERT_PHOTOS = 5;
export const MAX_ALERT_BYTES = 15 * 1024 * 1024;
export const PHOTO_LINK_DAYS = 7;

export function problemPhotoRules(st: St) {
  const m = String(st.problemAlertPhotos ?? "off");
  return {
    mode: (m === "links" || m === "attach" ? m : "off") as "off" | "links" | "attach",
    damageOnly: st.problemAlertPhotoKinds === "damage" && st.photoTypesOn === true,
    required: st.problemPhotoRequired === true || st.problemPhotoRequired === "true",
  };
}

async function stopPhotos(orderId: number, stop: "delivery" | "pickup", damageOnly: boolean) {
  const P = schema.deliveryPhotos;
  return db
    .select()
    .from(P)
    .where(and(eq(P.orderId, orderId), eq(P.stop, stop), damageOnly ? inArray(P.photoType, ["damage"]) : undefined))
    .orderBy(desc(P.createdAt), desc(P.id))
    .limit(MAX_ALERT_PHOTOS);
}

/** The block message when a problem report needs a photo first, or null. */
export async function problemPhotoBlock(orderId: number, stop: "delivery" | "pickup", st: St): Promise<string | null> {
  const r = problemPhotoRules(st);
  if (!r.required) return null;
  if ((await stopPhotos(orderId, stop, r.damageOnly)).length) return null;
  return `Add a photo of the problem first (Add photo${r.damageOnly ? ", type Damage" : ""}). A photo is needed before a problem is reported.`;
}

/** What goes with the Owner's problem email: attachments and/or a list of links. Never throws (the alert still goes). */
export async function problemAlertPhotos(orderId: number, stop: "delivery" | "pickup", st: St, now = Date.now()): Promise<{ attachments: { filename: string; content: string }[]; text: string }> {
  const none = { attachments: [], text: "" };
  try {
    const r = problemPhotoRules(st);
    if (r.mode === "off") return none;
    const photos = await stopPhotos(orderId, stop, r.damageOnly);
    if (!photos.length) return { attachments: [], text: "\n\nNo photos were added to this stop." };
    const { deliveryPhotoLink } = await import("@/lib/signed-link");
    const links = photos.map((p, i) => `${i + 1}) ${deliveryPhotoLink(p.id, now, PHOTO_LINK_DAYS * 86_400)}`);
    if (r.mode === "links") return { attachments: [], text: `\n\nPhotos of this ${stop} (links work for ${PHOTO_LINK_DAYS} days):\n${links.join("\n")}` };
    const { r2Get } = await import("@/lib/r2");
    const attachments: { filename: string; content: string }[] = [];
    let bytes = 0;
    const skipped: string[] = [];
    for (const [i, p] of photos.entries()) {
      const res = await r2Get(p.storageKey).catch(() => null);
      const buf = res?.ok ? Buffer.from(await res.arrayBuffer()) : null;
      if (!buf || bytes + buf.length > MAX_ALERT_BYTES) {
        skipped.push(links[i]);
        continue;
      }
      bytes += buf.length;
      const ext = p.contentType === "image/png" ? "png" : p.contentType === "image/webp" ? "webp" : "jpg";
      attachments.push({ filename: `${stop}-photo-${i + 1}.${ext}`, content: buf.toString("base64") });
    }
    return { attachments, text: `\n\n${attachments.length} photo${attachments.length === 1 ? "" : "s"} of this ${stop} attached.${skipped.length ? ` The rest as links (${PHOTO_LINK_DAYS} days):\n${skipped.join("\n")}` : ""}` };
  } catch {
    return none;
  }
}
