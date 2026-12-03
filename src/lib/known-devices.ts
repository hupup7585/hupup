import crypto from "node:crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { config } from "@/lib/config";

/*
 * Remembered devices, "Keep this device signed in" and the sign-in report (Abraham, Nov 29, 2026, 12:14 and 12:15 AM).
 *
 * - Every successful sign-in remembers its computer or phone with a lasting secure cookie (only a hash of it is kept).
 * - The Owner's remembered device can still sign in with the right code or password while the account is locked by
 *   wrong tries from somewhere else; it has its own wrong-try count (5, then 15 minutes), so a remembered device can't
 *   be used to guess either. Wrong tries from unknown devices lock the account as before.
 * - The first sign-in from a device can alert the Owner (Admin switch, on), held over Shabbes and Yom Tov.
 * - Passwords and codes are never written anywhere here.
 */

export const DEVICE_COOKIE = "hup_device";
/** Marks a session kept signed in, so the middleware keeps its cookie fresh (browsers end cookies after 400 days). */
export const KEEP_COOKIE = "hup_keep";
export const COOKIE_DAYS = 400;
export const DEVICE_MAX_FAILURES = 5;
export const DEVICE_LOCK_MINUTES = 15;

const hash = async (v: string) => (await import("@/lib/auth")).hmac(v);
/**
 * U18 (05:58 deep check): one device cookie for the browser, a remembered-device mark for each staff member on it. The
 * mark's hash includes the staff member, so another person signing in on the same browser adds their own mark and
 * never replaces the cookie (before, it did, and the Owner's remembered device was lost). Marks made before keep
 * the plain hash and still count for their own staff member.
 */
const userHash = async (token: string, userId: number) => hash(`${token}:user:${userId}`);

/** "iPhone, Safari", "Windows PC, Chrome", "Android phone, Chrome"... from the browser line; "Unknown device" if none. */
export function deviceLabel(ua: string | null | undefined): string {
  if (!ua) return "Unknown device";
  const os = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? /Mobile/.test(ua)
          ? "Android phone"
          : "Android tablet"
        : /Windows/.test(ua)
          ? "Windows PC"
          : /Mac OS X|Macintosh/.test(ua)
            ? "Mac"
            : /CrOS/.test(ua)
              ? "Chromebook"
              : /Linux/.test(ua)
                ? "Linux PC"
                : "";
  const browser = /SamsungBrowser\//.test(ua)
    ? "Samsung Internet"
    : /Edg\//.test(ua)
      ? "Edge"
      : /(CriOS|Chrome)\//.test(ua)
        ? "Chrome"
        : /(FxiOS|Firefox)\//.test(ua)
          ? "Firefox"
          : /Safari\//.test(ua)
            ? "Safari"
            : "";
  return [os, browser].filter(Boolean).join(", ") || "Unknown device";
}

/**
 * About where the sign-in came from: city and state from Vercel's free request location headers ("Monroe, NY"), the
 * country added outside the US; null when Vercel sent none (shown as "unknown"). No paid lookup service.
 */
export function requestLocation(h: Headers): string | null {
  const dec = (v: string | null) => {
    if (!v) return "";
    try {
      return decodeURIComponent(v).replace(/[\r\n]/g, " ").trim().slice(0, 60);
    } catch {
      return v.trim().slice(0, 60);
    }
  };
  const city = dec(h.get("x-vercel-ip-city"));
  const region = dec(h.get("x-vercel-ip-country-region"));
  const country = dec(h.get("x-vercel-ip-country"));
  const place = [city, region].filter(Boolean).join(", ");
  if (!place && !country) return null;
  if (!country || country === "US") return place || "United States";
  return [place, country].filter(Boolean).join(", ");
}

export const placeWords = (location: string | null | undefined) => location || "unknown";

type Device = typeof schema.knownDevices.$inferSelect;

/** This browser's remembered device for this staff member (not removed), from its cookie. */
export async function currentDevice(userId: number | null | undefined): Promise<Device | null> {
  if (!userId) return null;
  const { cookies } = await import("next/headers");
  const token = (await cookies()).get(DEVICE_COOKIE)?.value;
  if (!token) return null;
  const [d] = await db
    .select()
    .from(schema.knownDevices)
    .where(and(inArray(schema.knownDevices.tokenHash, [await userHash(token, userId), await hash(token)]), eq(schema.knownDevices.userId, userId), isNull(schema.knownDevices.removedAt)))
    .limit(1);
  return d ?? null;
}

/** After a successful sign-in: the device is remembered (a new cookie when it wasn't). */
export async function rememberDevice(userId: number, ua: string | null, location: string | null): Promise<{ device: Device; isNew: boolean }> {
  const known = await currentDevice(userId);
  if (known) {
    const [d] = await db
      .update(schema.knownDevices)
      .set({ lastSeenAt: new Date(), device: deviceLabel(ua), location: location ?? known.location, failedLogins: 0, lockedUntil: null })
      .where(eq(schema.knownDevices.id, known.id))
      .returning();
    return { device: d ?? known, isNew: false };
  }
  // U18: the browser's cookie is kept when it has one (another staff member's mark stays); a new one only when none
  const { cookies } = await import("next/headers");
  const jar = await cookies();
  const had = jar.get(DEVICE_COOKIE)?.value;
  const token = had && had.length >= 20 ? had : crypto.randomBytes(32).toString("base64url");
  const tokenHash = await userHash(token, userId);
  // a mark this staff member removed earlier on this browser comes back as a new remembered device (the old row is
  // kept for the sign-in report, never deleted)
  const [again] = await db
    .update(schema.knownDevices)
    .set({ removedAt: null, lastSeenAt: new Date(), device: deviceLabel(ua), location, failedLogins: 0, lockedUntil: null })
    .where(and(eq(schema.knownDevices.tokenHash, tokenHash), eq(schema.knownDevices.userId, userId)))
    .returning();
  const [d] = again ? [again] : await db.insert(schema.knownDevices).values({ userId, tokenHash, device: deviceLabel(ua), location }).returning();
  if (token !== had) jar.set(DEVICE_COOKIE, token, { httpOnly: true, secure: config.isProd(), sameSite: "lax", path: "/", maxAge: COOKIE_DAYS * 86_400 });
  return { device: d, isNew: true };
}

/**
 * A wrong password from the Owner's remembered device: counted on that device only (the try is used up before the
 * compare, as for the account). Returns false when this device is locked (its own 5 wrong tries, 15 minutes).
 */
export async function useDeviceTry(deviceId: number): Promise<boolean> {
  const [r] = await db
    .update(schema.knownDevices)
    .set({
      failedLogins: sql`CASE WHEN ${schema.knownDevices.lockedUntil} IS NOT NULL AND ${schema.knownDevices.lockedUntil} <= now() THEN 1 ELSE ${schema.knownDevices.failedLogins} + 1 END`,
      lockedUntil: sql`CASE WHEN ${schema.knownDevices.lockedUntil} <= now() THEN NULL ELSE ${schema.knownDevices.lockedUntil} END`,
    })
    .where(eq(schema.knownDevices.id, deviceId))
    .returning({ failures: schema.knownDevices.failedLogins, lockedUntil: schema.knownDevices.lockedUntil });
  if (!r) return false;
  if (r.lockedUntil && r.lockedUntil > new Date()) return false;
  return r.failures <= DEVICE_MAX_FAILURES;
}

/** The device's own lock after its 5th wrong try. */
export async function lockDeviceIfDue(deviceId: number) {
  await db
    .update(schema.knownDevices)
    .set({ lockedUntil: new Date(Date.now() + DEVICE_LOCK_MINUTES * 60_000) })
    .where(and(eq(schema.knownDevices.id, deviceId), sql`${schema.knownDevices.failedLogins} >= ${DEVICE_MAX_FAILURES}`));
}

/** Sign out one sign-in (its session ends now). */
export async function signOutSignIn(signInId: number, byUserId: number | null) {
  const [s] = await db.select().from(schema.signIns).where(eq(schema.signIns.id, signInId)).limit(1);
  if (!s) return false;
  await db.delete(schema.adminSessions).where(eq(schema.adminSessions.tokenHash, s.tokenHash));
  await db.update(schema.signIns).set({ signedOutAt: new Date(), endReason: "revoked" }).where(and(eq(schema.signIns.id, s.id), isNull(schema.signIns.signedOutAt)));
  await db.insert(schema.auditLog).values({ userId: byUserId, action: "auth.signed_out_by_owner", entityType: "sign_in", entityId: String(s.id), after: { userId: s.userId } });
  return true;
}

/** Remove a remembered device: it is forgotten (no more lockout bypass) and everything signed in from it is signed out. */
export async function removeDevice(deviceId: number, byUserId: number | null) {
  const [d] = await db.update(schema.knownDevices).set({ removedAt: new Date() }).where(and(eq(schema.knownDevices.id, deviceId), isNull(schema.knownDevices.removedAt))).returning();
  if (!d) return false;
  const open = await db.select({ id: schema.signIns.id, tokenHash: schema.signIns.tokenHash }).from(schema.signIns).where(and(eq(schema.signIns.deviceId, deviceId), isNull(schema.signIns.signedOutAt)));
  if (open.length) {
    await db.delete(schema.adminSessions).where(inArray(schema.adminSessions.tokenHash, open.map((o) => o.tokenHash)));
    await db.update(schema.signIns).set({ signedOutAt: new Date(), endReason: "revoked" }).where(inArray(schema.signIns.id, open.map((o) => o.id)));
  }
  await db.insert(schema.auditLog).values({ userId: byUserId, action: "auth.device_removed", entityType: "known_device", entityId: String(d.id), after: { userId: d.userId, device: d.device, signedOut: open.length } });
  return true;
}

/**
 * Phase 1 item O5 (Website-First p9 §13 "session revocation"; Complete Rental System p15 "session revocation"; checklist
 * 611 "admin logout of all sessions"). Sign out every sign-in of one person, or of everyone, at once (Owner only).
 * The Owner's own current sign-in is kept so the Owner is not thrown out. The same as Sign Out on each line: the
 * session ends and the sign-in is marked "revoked"; nothing else is touched.
 */
export async function signOutEverywhere(who: { userId: number } | "everyone", byUserId: number | null, keepSessionId?: number | null) {
  const keep = keepSessionId ? (await db.select({ t: schema.adminSessions.tokenHash }).from(schema.adminSessions).where(eq(schema.adminSessions.id, keepSessionId)).limit(1))[0]?.t ?? null : null;
  const sessions = await db
    .select({ id: schema.adminSessions.id, tokenHash: schema.adminSessions.tokenHash })
    .from(schema.adminSessions)
    .where(who === "everyone" ? undefined : eq(schema.adminSessions.userId, who.userId));
  const ending = sessions.filter((x) => x.tokenHash !== keep);
  if (ending.length) {
    await db.delete(schema.adminSessions).where(inArray(schema.adminSessions.id, ending.map((x) => x.id)));
    await db
      .update(schema.signIns)
      .set({ signedOutAt: new Date(), endReason: "revoked" })
      .where(and(inArray(schema.signIns.tokenHash, ending.map((x) => x.tokenHash)), isNull(schema.signIns.signedOutAt)));
  }
  await db.insert(schema.auditLog).values({ userId: byUserId, action: "auth.signed_out_everywhere", entityType: "admin_user", entityId: who === "everyone" ? "everyone" : String(who.userId), after: { signedOut: ending.length } });
  return ending.length;
}

/* ---------- the new-device alert ---------- */

async function alertText(signInId: number) {
  const [r] = await db
    .select({ s: schema.signIns, name: schema.adminUsers.name, role: schema.adminUsers.role })
    .from(schema.signIns)
    .leftJoin(schema.adminUsers, eq(schema.adminUsers.id, schema.signIns.userId))
    .where(eq(schema.signIns.id, signInId))
    .limit(1);
  if (!r) return null;
  const { alertDateTime } = await import("@/lib/voicemail");
  const { METHOD_WORDS } = await import("@/lib/sign-in-log");
  const { OWNER_FULL_NAME } = await import("@/lib/config");
  const who = r.name ?? OWNER_FULL_NAME;
  const device = deviceLabel(r.s.userAgent);
  const when = alertDateTime(r.s.signedInAt);
  const where = placeWords(r.s.location);
  const link = `${config.baseUrl()}/admin/staff#devices`;
  return {
    subject: `Hup Up Attractions: a new device signed in to Admin (${who})`,
    body: [`${who} signed in to Admin from a computer or phone that never signed in before.`, "", `Device: ${device}`, `About where: ${where}`, `When: ${when}`, `How: ${METHOD_WORDS[r.s.method] ?? r.s.method}`, `Kept signed in: ${r.s.keptSignedIn ? "yes" : "no"}`, "", `If this was not you or your staff, sign it out or remove the device here: ${link}`].join("\n"),
    text: `Hup Up Attractions: new device signed in to Admin: ${who}, ${device}, ${where}, ${when}. Not you? Admin > Staff > Sign-ins and devices.`,
  };
}

async function sendAlert(signInId: number) {
  const a = await alertText(signInId);
  if (!a) return;
  const { sendEmail, sendSms } = await import("@/lib/notify");
  const { getSettings } = await import("@/lib/settings");
  const st = await getSettings();
  const to = config.adminEmail();
  if (st.newDeviceAlertOn && to) await sendEmail(to, a.subject, a.body).catch(() => null);
  // O6 (checklist 606 "email confirmation on new devices"): with "newDeviceEmailToStaff" on (off by default), the staff
  // member who signed in gets the same email at their own saved address (the Owner's goes to the Owner, as above)
  if (st.newDeviceEmailToStaff === true) {
    const [row] = await db.select({ email: schema.adminUsers.email, role: schema.adminUsers.role }).from(schema.signIns).innerJoin(schema.adminUsers, eq(schema.adminUsers.id, schema.signIns.userId)).where(eq(schema.signIns.id, signInId)).limit(1);
    if (row?.email && row.role !== "owner" && row.email.toLowerCase() !== (to ?? "").toLowerCase()) await sendEmail(row.email, a.subject, a.body).catch(() => null);
  }
  const phone = config.adminPhone();
  const { textingActive } = await import("@/lib/voicemail");
  // event owner_alert: a staff alert text, held over Shabbes and Yom Tov like every staff alert
  if (st.newDeviceAlertOn && phone && textingActive()) await sendSms(phone, a.text, { kind: "system", event: "owner_alert" }).catch(() => null);
}

/** The first sign-in from a device: the Owner's alert now, or once Shabbes / Yom Tov ends. */
export async function newDeviceAlert(signInId: number, now = new Date()) {
  const { getSettings } = await import("@/lib/settings");
  const s = await getSettings();
  if (!s.newDeviceAlertOn && s.newDeviceEmailToStaff !== true) return "off" as const;
  const { bookingLock } = await import("@/lib/jewish-calendar");
  const lock = bookingLock(now, s as never);
  if (lock.locked) {
    await db.update(schema.signIns).set({ alertPending: true }).where(eq(schema.signIns.id, signInId));
    if (lock.opensAt) await (await import("@/lib/wake-flags")).armWake("held-texts", lock.opensAt, { earliest: true }) // the same wake as staff alert texts held for Shabbes;
    return "held" as const;
  }
  await sendAlert(signInId);
  return "sent" as const;
}

/** The scheduled job: new-device alerts held over Shabbes / Yom Tov go out once it ends (each claimed once). */
export async function sendPendingDeviceAlerts(now = new Date()) {
  const { getSettings } = await import("@/lib/settings");
  const { bookingLock } = await import("@/lib/jewish-calendar");
  if (bookingLock(now, (await getSettings()) as never).locked) return { sent: 0 };
  // Deep check Nov 29 U20: each alert is claimed on its own and a failed one does not stop the rest (all were cleared
  // first, so one error lost that alert and every later one)
  const waiting = await db.select({ id: schema.signIns.id }).from(schema.signIns).where(eq(schema.signIns.alertPending, true));
  let sent = 0;
  for (const w of waiting) {
    const [claimed] = await db.update(schema.signIns).set({ alertPending: false }).where(and(eq(schema.signIns.id, w.id), eq(schema.signIns.alertPending, true))).returning({ id: schema.signIns.id });
    if (!claimed) continue; // another run has it
    try {
      await sendAlert(w.id);
      sent++;
    } catch (e) {
      console.error("[new-device alert] could not send, kept for the next run:", e);
      await db.update(schema.signIns).set({ alertPending: true }).where(eq(schema.signIns.id, w.id));
    }
  }
  return { sent };
}

/* ---------- the report (Staff > Sign-ins and devices) ---------- */

/** Every sign-in, newest first: who, when, how, device, about where, kept signed in, and whether it is still signed in. */
export async function signInReport(limit = 200, now = new Date()) {
  const { signInLog } = await import("@/lib/sign-in-log");
  const rows = await signInLog(limit, now);
  return rows.map((r) => ({ ...r, deviceName: deviceLabel(r.userAgent), place: placeWords(r.location), kept: r.keptSignedIn }));
}

/** Remembered devices (not removed), newest use first. */
export async function rememberedDevices() {
  const { OWNER_FULL_NAME } = await import("@/lib/config");
  const rows = await db
    .select({ d: schema.knownDevices, name: schema.adminUsers.name })
    .from(schema.knownDevices)
    .leftJoin(schema.adminUsers, eq(schema.adminUsers.id, schema.knownDevices.userId))
    .where(isNull(schema.knownDevices.removedAt))
    .orderBy(desc(schema.knownDevices.lastSeenAt));
  return rows.map((r) => ({ ...r.d, name: r.name ?? OWNER_FULL_NAME, place: placeWords(r.d.location) }));
}

/** Sessions signed in right now (not signed out, not run out). */
export async function signedInNow(now = new Date()) {
  return (await signInReport(500, now)).filter((r) => !r.signedOutAt && r.expiresAt > now);
}

