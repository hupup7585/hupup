import bcrypt from "bcryptjs";
import { nameForAlerts } from "@/lib/name-last-first";
import { householdName } from "@/lib/household-name";
import { and, asc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BUSINESS_NAME, config } from "@/lib/config";
import { toE164 } from "@/lib/phone";
import { sendEmail } from "@/lib/notify";
import { validPin } from "@/lib/vm-access";
import { deletePieces } from "@/lib/vm-audio";
import { r2Delete } from "@/lib/r2";

/**
 * Full voicemail by phone (Abraham, Nov 23, 2026). Personal boxes for the Owner and the Secretary (each with its own
 * password, default 1234), plus the shared boxes (general voicemail and the extension boxes) they can open.
 */
export type Box = typeof schema.voicemailBoxes.$inferSelect;
export type Msg = typeof schema.voicemails.$inferSelect;
export type Mode = "new" | "saved" | "deleted";
export const DELETED_KEEP_DAYS = 30;
const PERSONAL_ROLES = ["owner", "secretary"] as const;

/** One personal box per active Owner and Secretary user (created the first time anyone signs in). */
export async function ensurePersonalBoxes(): Promise<Box[]> {
  const users = await db
    .select({ id: schema.adminUsers.id, name: schema.adminUsers.name, role: schema.adminUsers.role, email: schema.adminUsers.email, active: schema.adminUsers.active })
    .from(schema.adminUsers)
    .where(inArray(schema.adminUsers.role, [...PERSONAL_ROLES]));
  const have = await db.select().from(schema.voicemailBoxes).where(isNotNull(schema.voicemailBoxes.ownerUserId));
  const used = new Set(have.map((b) => b.boxNumber).filter(Boolean));
  for (const u of users.filter((x) => x.active !== false).sort((a, b) => (a.role === "owner" ? -1 : b.role === "owner" ? 1 : a.id - b.id))) {
    if (have.some((b) => b.ownerUserId === u.id)) continue;
    let n = u.role === "owner" ? 1 : 2;
    while (used.has(String(n))) n++;
    used.add(String(n));
    const [b] = await db
      .insert(schema.voicemailBoxes)
      .values({ name: `${u.name || (u.role === "owner" ? "Owner" : "Secretary")}`, ownerUserId: u.id, boxNumber: String(n), notifyEmail: u.email ? [u.email] : [] })
      .onConflictDoNothing()
      .returning();
    if (b) have.push(b);
  }
  return have;
}

/** Caller ID first (a staff phone saved in Admin), else null (then the box number is asked). */
export async function personalBoxForCaller(from: string | null | undefined): Promise<Box | null> {
  const e = toE164(from);
  if (!e) return null;
  await ensurePersonalBoxes();
  const [u] = await db
    .select({ id: schema.adminUsers.id })
    .from(schema.adminUsers)
    // Extra check F3 (Nov 27, 2026): a deactivated staff member's phone no longer opens their box
    .where(and(eq(schema.adminUsers.phone, e), inArray(schema.adminUsers.role, [...PERSONAL_ROLES]), eq(schema.adminUsers.active, true)))
    .limit(1);
  if (!u) return null;
  const [b] = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.ownerUserId, u.id)).limit(1);
  return b ?? null;
}

export async function boxByNumber(n: string): Promise<Box | null> {
  await ensurePersonalBoxes();
  const [b] = await db.select().from(schema.voicemailBoxes).where(and(eq(schema.voicemailBoxes.boxNumber, n.trim()), isNotNull(schema.voicemailBoxes.ownerUserId))).limit(1);
  if (!b) return null;
  // Extra check F3 (Nov 27, 2026): the box of a deactivated staff member can't be opened by its number either
  // (the caller hears the same "no such box" as for a wrong number); its messages stay for the Owner in Admin
  const [owner] = await db.select({ active: schema.adminUsers.active }).from(schema.adminUsers).where(eq(schema.adminUsers.id, b.ownerUserId!)).limit(1);
  return owner?.active ? b : null;
}

export async function getBox(id: number): Promise<Box | null> {
  const [b] = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.id, id)).limit(1);
  return b ?? null;
}

/** The password check: 3 wrong tries lock the box for 15 minutes and email the Owner. */
export async function checkBoxPin(box: Box, pin: string, now = new Date()): Promise<"ok" | "wrong" | "locked" | "no_pin"> {
  // Hotline deep check A item 13 (Abraham, Dec 1, 2026, 12:20 PM ET): no default password. A box with no password set
  // in Admin is refused (the Owner box could charge a card with 1234); no try is used up
  if (!box.pinHash) return "no_pin";
  const { vmAccessRules } = await import("@/lib/vm-access");
  const VM_PIN_TRIES = (await vmAccessRules()).tries; // new plan 9A item 10: Admin, 3
  // Extra check I1 (Nov 27, 2026): the lock and the count are read and changed by the database in one step each, so
  // several calls guessing at the same moment share the same 3 tries (before, each call got its own 3)
  const b = schema.voicemailBoxes;
  const open = and(eq(b.id, box.id), or(isNull(b.lockedUntil), lte(b.lockedUntil, now)));
  // Deep check 06:00 M20: a try is used up BEFORE the password is compared, so in a burst of guesses only the first 3
  // are compared at all; the rest are "locked" whatever they are (the right one hidden among many could get in before)
  const [r] = await db
    .update(b)
    .set({ wrongTries: sql`CASE WHEN ${b.lockedUntil} IS NOT NULL THEN 1 ELSE ${b.wrongTries} + 1 END`, lockedUntil: null })
    .where(open)
    .returning({ tries: b.wrongTries });
  if (!r) return "locked";
  if (r.tries > VM_PIN_TRIES) {
    // Deep check 11-28 B5: past 3 tries with no lock written (the try that reached 3 stopped before writing it): the
    // lock is written now, so it runs out by itself instead of keeping the box shut for good. Whichever call writes
    // the lock tells the Owner (once): the same lock step as the third wrong try
    await lockBox(box, now, and(eq(b.id, box.id), isNull(b.lockedUntil), gte(b.wrongTries, VM_PIN_TRIES + 1)));
    return "locked";
  }
  const ok = Boolean(pin) && (await bcrypt.compare(pin, box.pinHash));
  if (ok) {
    const [done] = await db.update(b).set({ wrongTries: 0, lockedUntil: null }).where(open).returning({ id: b.id });
    return done ? "ok" : "locked"; // locked by another call's wrong tries meanwhile
  }
  if (r.tries < VM_PIN_TRIES) return "wrong";
  await lockBox(box, now, and(open, gte(b.wrongTries, VM_PIN_TRIES)));
  return "locked";
}

/**
 * Write the box's lock (only when `where` still matches, so one call does it) and, for that call only, the audit line
 * and the Owner's email. Deep check 0300 item 20 (Nov 29, 2026): the third lockout of this box within 24 hours locks it
 * for 24 hours.
 */
async function lockBox(box: Box, now: Date, where: ReturnType<typeof and>) {
  const b = schema.voicemailBoxes;
  const { VM_LONG_LOCK_AFTER, VM_LONG_LOCK_HOURS, vmAccessRules } = await import("@/lib/vm-access");
  const { tries: VM_PIN_TRIES, lockMinutes: VM_LOCK_MINUTES } = await vmAccessRules(); // new plan 9A item 10
  const earlier = await db
    .select({ id: schema.auditLog.id })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "voicemail.box_locked"), eq(schema.auditLog.entityId, String(box.id)), gte(schema.auditLog.createdAt, new Date(now.getTime() - VM_LONG_LOCK_HOURS * 3_600_000))));
  const long = earlier.length + 1 >= VM_LONG_LOCK_AFTER;
  const until = new Date(now.getTime() + (long ? VM_LONG_LOCK_HOURS * 3_600_000 : VM_LOCK_MINUTES * 60_000));
  // Only the call that sets the lock emails the Owner
  const [locked] = await db.update(b).set({ wrongTries: 0, lockedUntil: until }).where(where).returning({ id: b.id });
  if (locked) await db.insert(schema.auditLog).values({ action: "voicemail.box_locked", entityType: "voicemail_box", entityId: String(box.id), after: { until: until.toISOString(), long } });
  if (locked && config.adminEmail())
    await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("locked", config.adminEmail(), `${BUSINESS_NAME}: voicemail box ${box.boxNumber ?? box.id} locked`, `Voicemail box ${box.boxNumber ?? ""} (${box.name}) was locked for ${long ? `${VM_LONG_LOCK_HOURS} hours (${VM_LONG_LOCK_AFTER} lockouts within a day)` : `${VM_LOCK_MINUTES} minutes`} after ${VM_PIN_TRIES} wrong passwords on the phone. The Owner can unlock it in Admin > Voicemail by setting its password again.`).catch(() => null);
}

export async function setBoxPin(boxId: number, pin: string) {
  if (!validPin(pin)) throw new Error("A password is 4 to 8 digits.");
  await db.update(schema.voicemailBoxes).set({ pinHash: await bcrypt.hash(pin, 10), wrongTries: 0, lockedUntil: null }).where(eq(schema.voicemailBoxes.id, boxId));
}

const visible = and(eq(schema.voicemails.state, "submitted"), isNull(schema.voicemails.purgedAt));

/** New (not heard), saved, or deleted (kept 30 days), oldest first. */
export async function listMessages(boxId: number, mode: Mode, now = new Date()): Promise<Msg[]> {
  const cutoff = new Date(now.getTime() - DELETED_KEEP_DAYS * 86_400_000);
  const where =
    mode === "new"
      ? and(isNull(schema.voicemails.deletedAt), isNull(schema.voicemails.heardAt))
      : mode === "saved"
        ? and(isNull(schema.voicemails.deletedAt), isNotNull(schema.voicemails.heardAt))
        : and(isNotNull(schema.voicemails.deletedAt), gt(schema.voicemails.deletedAt, cutoff));
  return db.select().from(schema.voicemails).where(and(eq(schema.voicemails.boxId, boxId), visible, where)).orderBy(asc(schema.voicemails.id));
}

export async function counts(boxId: number) {
  return { new: (await listMessages(boxId, "new")).length, saved: (await listMessages(boxId, "saved")).length, deleted: (await listMessages(boxId, "deleted")).length };
}

export async function getMsg(id: number): Promise<Msg | null> {
  const [v] = await db.select().from(schema.voicemails).where(eq(schema.voicemails.id, id)).limit(1);
  return v ?? null;
}

export async function logAction(a: { boxId?: number | null; voicemailId?: number | null; userId?: number | null; action: string; detail?: string | null; callSid?: string | null }) {
  await db.insert(schema.voicemailActions).values({ boxId: a.boxId ?? null, voicemailId: a.voicemailId ?? null, userId: a.userId ?? null, action: a.action, detail: a.detail ?? null, callSid: a.callSid ?? null });
}

export const saveMsg = (id: number) => db.update(schema.voicemails).set({ heardAt: new Date(), savedAt: new Date() }).where(eq(schema.voicemails.id, id));
export const eraseMsg = (id: number) => db.update(schema.voicemails).set({ deletedAt: new Date() }).where(eq(schema.voicemails.id, id));
export const restoreMsg = (id: number) => db.update(schema.voicemails).set({ deletedAt: null, heardAt: sql`COALESCE(${schema.voicemails.heardAt}, now())`, savedAt: new Date() }).where(eq(schema.voicemails.id, id));

/**
 * Erase forever: hidden for good; the pieces go only when no other copy (a forwarded one) still plays the same audio.
 * Deep check 06:00 M62 (Nov 28, 2026): with `removeRecording` (the caller pressed 7 to erase forever by phone) the
 * Twilio recording goes too, with the last copy, as Admin "Delete for good" does. The daily 30-day clean-up does not
 * pass it, so it never removes a Twilio recording on its own (Admin says hidden messages keep their recording; the
 * 30-day rule for those is still Abraham's open decision I5).
 */
export async function eraseForever(id: number, opts: { removeRecording?: boolean } = {}) {
  const v = await getMsg(id);
  if (!v) return;
  await db.update(schema.voicemails).set({ purgedAt: new Date() }).where(eq(schema.voicemails.id, id));
  if (v.noteKey) await r2Delete(v.noteKey).catch(() => null);
  const audioId = v.audioOf ?? v.id;
  const [other] = await db
    .select({ id: schema.voicemails.id })
    .from(schema.voicemails)
    .where(and(or(eq(schema.voicemails.id, audioId), eq(schema.voicemails.audioOf, audioId)), isNull(schema.voicemails.purgedAt), ne(schema.voicemails.id, id)))
    .limit(1);
  if (other) return;
  const [orig] = await db.select().from(schema.voicemails).where(eq(schema.voicemails.id, audioId)).limit(1);
  if (opts.removeRecording && orig && !orig.recordingSid.startsWith("fwd-")) {
    try {
      const { getTwilio } = await import("@/lib/twilio-client");
      await getTwilio()?.recordings(orig.recordingSid).remove();
    } catch (e) {
      // already gone at Twilio is fine; anything else is logged (the caller already heard "erased")
      if ((e as { status?: number }).status !== 404) console.error("[voicemail] Twilio recording delete failed:", e);
    }
  }
  if (orig?.pieces) {
    await deletePieces(audioId, orig.pieces);
    await db.update(schema.voicemails).set({ pieces: null }).where(eq(schema.voicemails.id, audioId));
  }
}

/** Deleted messages older than 30 days are erased forever (daily). */
export async function purgeOldDeleted(now = new Date(), keepDays = DELETED_KEEP_DAYS): Promise<number> {
  const cutoff = new Date(now.getTime() - keepDays * 86_400_000);
  const old = await db.select({ id: schema.voicemails.id }).from(schema.voicemails).where(and(isNotNull(schema.voicemails.deletedAt), lt(schema.voicemails.deletedAt, cutoff), isNull(schema.voicemails.purgedAt)));
  for (const o of old) await eraseForever(o.id);
  return old.length;
}

/** Every box the signed-in person can send to or forward to (personal and shared), except one. */
export async function otherBoxes(exceptId: number): Promise<Box[]> {
  await ensurePersonalBoxes();
  const all = await db.select().from(schema.voicemailBoxes).where(and(eq(schema.voicemailBoxes.enabled, true), ne(schema.voicemailBoxes.id, exceptId))).orderBy(asc(schema.voicemailBoxes.id));
  return all.slice(0, 9);
}

/** The shared boxes (general voicemail and the extension boxes). */
export async function sharedBoxes(): Promise<Box[]> {
  return (await db.select().from(schema.voicemailBoxes).where(and(isNull(schema.voicemailBoxes.ownerUserId), eq(schema.voicemailBoxes.enabled, true))).orderBy(asc(schema.voicemailBoxes.id))).slice(0, 9);
}

/** Staff with an email saved in Admin (forward by email). */
export async function staffEmails(): Promise<{ id: number; name: string; email: string }[]> {
  const rows = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name, email: schema.adminUsers.email, active: schema.adminUsers.active }).from(schema.adminUsers).orderBy(asc(schema.adminUsers.id));
  return rows.filter((r) => r.email && r.active !== false).map((r) => ({ id: r.id, name: r.name || r.email!, email: r.email! })).slice(0, 9);
}

/** A copy in another box (the same audio; a recorded note can go first). */
export async function forwardToBox(v: Msg, toBoxId: number, fromBoxId: number, noteKey: string | null): Promise<number> {
  const [copy] = await db
    .insert(schema.voicemails)
    .values({ boxId: toBoxId, callSid: v.callSid, fromNumber: v.fromNumber, recordingSid: `fwd-${v.id}-${toBoxId}-${Date.now()}`, recordingUrl: v.recordingUrl, durationSec: v.durationSec, transcriptionStatus: "off", state: "submitted", fromBoxId, audioOf: v.audioOf ?? v.id, noteKey })
    .returning();
  return copy.id;
}

/** The caller's name when the number is a customer or in the directory. */
export async function callerName(number: string | null | undefined): Promise<string | null> {
  const e = toE164(number);
  if (!e) return null;
  const [c] = await db.select({ name: schema.customers.name }).from(schema.customers).where(eq(schema.customers.phone, e)).limit(1);
  // Abraham, Dec 1, 2026, 4:51 PM ET: last name first, like every other screen ("Gluck, Mordche")
  if (c?.name?.trim()) return nameForAlerts(c.name); // A47: first name first when the Owner turns it on
  try {
    const [d] = await db.select({ last: schema.directoryEntries.lastName, first: schema.directoryEntries.firstName }).from(schema.directoryEntries).where(eq(schema.directoryEntries.phone, e)).limit(2);
    return d ? (await nameForAlerts(householdName({ lastName: d.last ?? "", firstName: d.first ?? "" }))) || null : null;
  } catch {
    return null;
  }
}

/** Alerts for a personal box go to its owner's email (text alerts start after A2P). */
export async function setAlerts(box: Box, on: boolean) {
  const [u] = box.ownerUserId ? await db.select({ email: schema.adminUsers.email }).from(schema.adminUsers).where(eq(schema.adminUsers.id, box.ownerUserId)).limit(1) : [];
  await db.update(schema.voicemailBoxes).set({ alertsOn: on, notifyEmail: on && u?.email ? [u.email] : [] }).where(eq(schema.voicemailBoxes.id, box.id));
}
