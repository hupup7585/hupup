"use server";
import { isDbId } from "@/lib/db-id";

import { saveSetting } from "@/lib/settings";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { requireOwner, requireStaff } from "@/lib/auth";
import { deleteVoicemail, purgeVoicemail, restoreVoicemail } from "@/lib/voicemail";
import { toE164 } from "@/lib/phone";
import { setVmPin, validPin } from "@/lib/vm-access";

/** M64 (Abraham, Nov 27, 2026): a message in the Owner's personal box is never changed by anyone else. */
async function allowed(s: { role: string }, id: number): Promise<boolean> {
  if (!isDbId(id)) return false; // S36: 11+ digits never reach the database
  const [v] = await db.select({ boxId: schema.voicemails.boxId }).from(schema.voicemails).where(eq(schema.voicemails.id, id)).limit(1);
  const { canSeeVoicemail } = await import("@/lib/vm-privacy");
  return canSeeVoicemail(s, v);
}

async function audit(userId: number | null, action: string, entityId: number, after: Record<string, unknown> = {}) {
  await db.insert(schema.auditLog).values({ userId, action, entityType: "voicemail", entityId: String(entityId), after });
}

export async function setHeardAction(id: number, heard: boolean) {
  if (!isDbId(id)) return; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const s = await requireStaff(["owner", "secretary"]);
  if (!(await allowed(s, id))) return;
  await db.update(schema.voicemails).set({ heardAt: heard ? new Date() : null, heardBy: heard ? s.userId : null }).where(eq(schema.voicemails.id, id));
  await audit(s.userId, heard ? "voicemail.heard" : "voicemail.unheard", id);
  revalidatePath("/admin/voicemail");
}

export async function setUrgentAction(id: number, urgent: boolean) {
  if (!isDbId(id)) return; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const s = await requireStaff(["owner", "secretary"]);
  if (!(await allowed(s, id))) return;
  await db.update(schema.voicemails).set({ urgent }).where(eq(schema.voicemails.id, id));
  await audit(s.userId, "voicemail.urgent", id, { urgent });
  revalidatePath("/admin/voicemail");
}

export async function deleteVoicemailAction(id: number) {
  if (!isDbId(id)) return; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const s = await requireStaff(["owner", "secretary"]);
  if (!(await allowed(s, id))) return;
  await deleteVoicemail(id);
  await audit(s.userId, "voicemail.hidden", id);
  revalidatePath("/admin/voicemail");
}

/** Owner: show a hidden message again. */
export async function restoreVoicemailAction(id: number) {
  if (!isDbId(id)) return; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const s = await requireOwner("/admin/voicemail");
  await restoreVoicemail(id);
  await audit(s.userId, "voicemail.restored", id);
  revalidatePath("/admin/voicemail");
}

/** Owner only, after the confirm step: remove the recording for good. */
export async function purgeVoicemailAction(id: number) {
  if (!isDbId(id)) return; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const s = await requireOwner("/admin/voicemail");
  const ok = await purgeVoicemail(id);
  await audit(s.userId, ok ? "voicemail.deleted_for_good" : "voicemail.delete_for_good_failed", id);
  revalidatePath("/admin/voicemail");
}

/** Box settings (Owner): greeting, transcription, length, who gets alerted. */
export async function saveBoxAction(form: FormData) {
  const s = await requireOwner("/admin/voicemail");
  const id = Number(form.get("id"));
  if (!isDbId(id)) return; // deep audit (Dec 1, 2026): a crafted id never reaches the database (Z24)
  const list = (k: string) => String(form.get(k) || "").split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
  const phones = list("notifySms").map((p) => toE164(p)).filter((p): p is string => Boolean(p));
  const emails = list("notifyEmail").filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
  const after = {
    greetingText: String(form.get("greetingText") || "").trim().slice(0, 600) || null,
    transcribe: form.get("transcribe") === "on",
    enabled: form.get("enabled") === "on",
    maxLengthSec: Math.min(600, Math.max(10, Number(form.get("maxLengthSec")) || 120)),
    notifySms: phones,
    notifyEmail: emails,
  };
  await db.update(schema.voicemailBoxes).set(after).where(eq(schema.voicemailBoxes.id, id));
  await saveSetting("voicemailMms", form.get("voicemailMms") === "on", s.userId);
  await saveSetting("missedCallAlerts", form.get("missedCallAlerts") === "on", s.userId);
  await saveSetting("incomingTextEmail", form.get("incomingTextEmail") === "on", s.userId);
  await db.insert(schema.auditLog).values({ userId: s.userId, action: "voicemail_box.updated", entityType: "voicemail_box", entityId: String(id), after });
  revalidatePath("/admin/voicemail");
}

/** Owner: set or change the voicemail PIN for staff access by phone (stored hashed only). */
export async function setVmPinAction(form: FormData) {
  const s = await requireOwner("/admin/voicemail");
  const pin = String(form.get("pin") || "").trim();
  const again = String(form.get("pinAgain") || "").trim();
  if (!validPin(pin) || pin !== again) {
    revalidatePath("/admin/voicemail");
    return;
  }
  await setVmPin(pin, s.userId);
  await audit(s.userId, "voicemail.pin_changed", 0); // the PIN itself is never logged
  // a new PIN also ends a lockout (deep check 0300 item 20: the 24-hour lock after 3 lockouts in a day)
  await (await import("@/lib/vm-access")).logVmAccess(null, null, "pin_changed");
  revalidatePath("/admin/voicemail");
}

/**
 * Deep check 06:00 M63: the Owner sets or resets a staff box's password in Admin (4 to 8 digits, stored hashed only;
 * the box's wrong-try lock is cleared). The password itself is never logged.
 */
export async function setBoxPasswordAction(boxId: number, form: FormData) {
  const s = await requireOwner("/admin/voicemail");
  const pin = String(form.get("pin") || "").trim();
  if (!Number.isInteger(boxId) || boxId <= 0 || !validPin(pin)) {
    revalidatePath("/admin/voicemail");
    return;
  }
  const { getBox, setBoxPin, logAction } = await import("@/lib/vm-boxes");
  if (!(await getBox(boxId))) return;
  await setBoxPin(boxId, pin);
  await logAction({ boxId, userId: s.userId ?? null, action: "password set in Admin" });
  await audit(s.userId, "voicemail_box.password_set", boxId);
  revalidatePath("/admin/voicemail");
}

