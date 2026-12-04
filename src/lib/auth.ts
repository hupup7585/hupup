import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, desc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { config, BUSINESS_NAME, OWNER_FULL_NAME } from "@/lib/config";
import { sendEmail, sendSms } from "@/lib/notify";
import { toE164 } from "@/lib/phone";
import type { Role } from "@/lib/db/schema";

/**
 * Staff sign-in (Abram's decision): Owner and Secretary sign in with a password or a texted code; Delivery
 * with a texted code only. Codes go to the staff member's own phone; the owner's go to ADMIN_PHONE
 * (845-777-7585). Every sign-in attempt is written to the audit log.
 */

const { loginCodes, adminSessions, adminUsers } = schema;

export const SESSION_COOKIE = "hup_admin";
import { roleMayUse, signInNumbers, signInSettings } from "@/lib/sign-in-rules";
/** Item 64 (Dec 2, 2026): the sign-in numbers from Admin (All Settings, Sign-in), within safe limits; today's to start. */
const signInNums = async () => signInNumbers(await signInSettings());
/** A session kept signed in has no end of its own (signed out or removed only); this is just a far date. */
const KEPT_YEARS = 50;
export const MAX_PASSWORD_FAILURES = 5;
export const LOCK_MINUTES = 15;
export const MIN_PASSWORD_LENGTH = 10;

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s || (config.isProd() && s.length < 24)) throw new Error("AUTH_SECRET must be set (24+ chars)");
  return s;
}

export function hmac(value: string) {
  return crypto.createHmac("sha256", secret()).update(value).digest("hex");
}

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

export type StaffUser = { userId: number | null; role: Role; name: string; phone: string };

/** Who may sign in with this phone: an active staff account, or the owner's phone (ADMIN_PHONE) before accounts exist. */
export async function staffForPhone(rawPhone: string): Promise<StaffUser | null> {
  const phone = toE164(rawPhone);
  if (!phone) return null;
  const [u] = await db.select().from(adminUsers).where(eq(adminUsers.phone, phone)).limit(1);
  if (u) return u.active ? { userId: u.id, role: u.role, name: u.name, phone } : null;
  if (toE164(config.adminPhone()) === phone) {
    // deep check A-05 (Dec 3, 2026): the phone saved in Vercel only starts the very first Owner account. Once an active
    // Owner account exists (for example after the Owner changed his phone in Staff), the old number is refused like
    // any unknown number, so it can never make a second Owner.
    const [owner] = await db.select({ id: adminUsers.id }).from(adminUsers).where(and(eq(adminUsers.role, "owner"), eq(adminUsers.active, true))).limit(1);
    if (!owner) return { userId: null, role: "owner", name: OWNER_FULL_NAME, phone };
    await audit("login.admin_phone_refused", null, { reason: "owner_account_exists" }).catch(() => undefined);
  }
  return null;
}

/**
 * Sign-in with one "Username" field (Abraham, Nov 14, 2026): staff type their username, phone number or email, and
 * this finds the phone number on their account (the code and password checks still work by that number). Anything
 * that matches no account is passed on as typed, so the same safe "if that ... has an account" answers apply.
 */
export async function loginPhoneFor(identifier: string): Promise<string> {
  const v = identifier.trim();
  if (!v) return "";
  if (v.includes("@")) {
    const addr = v.toLowerCase();
    const [u] = await db.select({ phone: adminUsers.phone }).from(adminUsers).where(sql`lower(${adminUsers.email}) = ${addr}`).limit(1);
    if (u) return u.phone;
    const ownerAddr = (config.adminEmail() || "").toLowerCase();
    if (ownerAddr && ownerAddr === addr) return toE164(config.adminPhone()) ?? v;
    return v;
  }
  if (/^[\d\s()+.-]+$/.test(v) && v.replace(/\D/g, "").length >= 10) return toE164(v) ?? v;
  const name = v.toLowerCase();
  const [u] = await db.select({ phone: adminUsers.phone }).from(adminUsers).where(sql`lower(${adminUsers.username}) = ${name}`).limit(1);
  if (u) return u.phone;
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, "ownerUsername")).limit(1);
  const owner = typeof row?.value === "string" ? row.value.trim().toLowerCase() : "";
  if (owner && owner === name) return toE164(config.adminPhone()) ?? v;
  return v;
}

async function audit(action: string, userId: number | null, after: Record<string, unknown>) {
  const h = await headers();
  await db.insert(schema.auditLog).values({
    userId,
    action,
    entityType: "staff_login",
    after,
    ip: (h.get("x-forwarded-for") || "").split(",")[0].trim() || null,
    userAgent: h.get("user-agent")?.slice(0, 300) ?? null,
  });
}

const GENERIC = "If that username has a staff account that can use this, the code is on its way.";
/** Abraham: the Owner can also get the sign-in code by email; it always goes to this address. */
export const OWNER_CODE_EMAIL = "hupupattractions@gmail.com";

/**
 * The Owner's remembered device (Abraham, Nov 29, 2026, 12:14 AM): codes asked for on it have their own channel and
 * limits, so wrong tries or code requests from anywhere else never lock it out. Everyone else: null (as before).
 */
async function ownerDevice(staff: { role: Role; userId: number | null }) {
  if (staff.role !== "owner" || !staff.userId) return null;
  const { currentDevice } = await import("@/lib/known-devices");
  return currentDevice(staff.userId).catch(() => null);
}
const deviceChannel = (base: string, dev: { id: number } | null) => (dev ? `${base}:d${dev.id}` : base);

/** Where a staff member's email code goes: their saved email; the Owner falls back to the business email. */
async function staffEmail(staff: StaffUser): Promise<string | null> {
  if (staff.userId) {
    const [u] = await db.select({ email: adminUsers.email }).from(adminUsers).where(eq(adminUsers.id, staff.userId)).limit(1);
    if (u?.email?.trim()) return u.email.trim();
  }
  return staff.role === "owner" ? await ownerCodeEmail() : null;
}

/** O-04 (Dec 2, 2026): the Owner's code email from All Settings > Sign-in (ownerCodeEmail); blank = OWNER_CODE_EMAIL (today). */
export async function ownerCodeEmail(): Promise<string> {
  try {
    const { getSettings } = await import("@/lib/settings");
    const v = String(((await getSettings()) as unknown as Record<string, unknown>).ownerCodeEmail ?? "").trim();
    return /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(v) ? v : OWNER_CODE_EMAIL;
  } catch {
    return OWNER_CODE_EMAIL;
  }
}
const GENERIC_EMAIL = "If that username has a staff account that can use this, the code is on its way. Check the email on your staff account, and your spam folder.";
/**
 * Text codes only work once Twilio approves our texting registration (A2P 10DLC); until then carriers drop the texts.
 * On the live site we say so plainly instead of pretending a code is on its way. (Test and preview builds keep the
 * on-screen dev code.)
 */
export function smsLoginActive(env: Record<string, string | undefined> = process.env): boolean {
  if (env.VERCEL_ENV !== "production") return true;
  return Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_MESSAGING_SERVICE_SID);
}
export function emailLoginActive(env: Record<string, string | undefined> = process.env): boolean {
  return env.VERCEL_ENV !== "production" || Boolean(env.RESEND_API_KEY);
}
export const SMS_LOGIN_NOT_ACTIVE =
  "Not active yet: text codes start once Twilio approves our texting registration (A2P). Use \"By email\" or your password instead.";

export const EMAIL_NOT_SET_UP = "Not active yet: email codes need the email sender set up. Use your password instead.";

/**
 * Owner only: email the sign-in code to OWNER_CODE_EMAIL. Same 10-minute expiry, 5 attempts and send limit as the
 * text code. The reply never reveals whether the number is the Owner's.
 */
export async function sendLoginEmailCode(rawPhone: string): Promise<{ ok: boolean; message: string; devCode?: string }> {
  if (!emailLoginActive()) return { ok: false, message: EMAIL_NOT_SET_UP };
  const staff = await staffForPhone(rawPhone);
  // Abraham: the code goes to that staff member's saved email (the Owner: the business email if none is saved).
  // Delivery staff sign in by text code only.
  // item 64: which roles may use an emailed code is the Owner's (Delivery: texted code only, to start)
  const mayEmail = staff ? roleMayUse(staff.role, "email", await signInSettings()) : false;
  const to = !staff || !mayEmail ? null : await staffEmail(staff);
  if (!staff || !to) {
    await audit("login.email_code_refused", staff?.userId ?? null, { phone: toE164(rawPhone), role: staff?.role ?? null, reason: !staff ? "unknown" : !mayEmail ? (staff.role === "delivery" ? "delivery_text_only" : "way_not_allowed") : "no_email" });
    return { ok: true, message: GENERIC_EMAIL };
  }
  const channel = deviceChannel(`email:${staff.phone}`, await ownerDevice(staff));
  if (await tooManyTriesToday(channel)) {
    await audit("login.code_day_limit", staff.userId, { role: staff.role, by: "email" });
    return { ok: false, message: DAY_LIMIT_MESSAGE };
  }
  const recent = await db.execute(sql`SELECT COUNT(*)::int AS n FROM login_codes WHERE channel = ${channel} AND created_at > now() - interval '10 minutes'`);
  if ((recent.rows[0] as { n: number }).n >= (await signInNums()).codeSends) {
    await audit("login.code_limit", staff.userId, { role: staff.role, by: "email" });
    return { ok: false, message: "Too many codes requested. Please wait a few minutes." };
  }
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  const CODE_TTL_MIN = (await signInNums()).codeMinutes;
  // O-07: the words are the Owner's (All Settings > Sign-in), blank = today's; {code} and {minutes} always kept
  const { loadCodeWords } = await import("@/lib/sign-in-code-words");
  const res = await sendEmail(to, await loadCodeWords("signInCodeEmailSubject", code, CODE_TTL_MIN), await loadCodeWords("signInCodeEmailWords", code, CODE_TTL_MIN), undefined, { kind: "code" });
  await audit("login.email_code_sent", staff.userId, { role: staff.role, sent: res.sent });
  if (!res.sent) return { ok: false, message: EMAIL_NOT_SET_UP };
  await db.insert(loginCodes).values({ userId: staff.userId, channel, codeHash: hmac(code), expiresAt: new Date(Date.now() + CODE_TTL_MIN * 60_000) });
  return { ok: true, message: GENERIC_EMAIL, devCode: res.dev ? code : undefined };
}

/**
 * Deep check Nov 29 08:58 D9: code tries are also capped per day (20 in 24 hours per channel), so codes can't be guessed
 * all day long (5 sends per 10 minutes x 5 tries was about 7,200 guesses a day). The Owner's remembered device has its
 * own channel, so guesses from elsewhere never lock it out (Abraham, Nov 29, 12:14 AM).
 */
const MAX_CODE_TRIES_PER_DAY = 20;
/**
 * Q55 (Abraham, Dec 1, 2026): the number of wrong tries before each lock is the Owner's to change (All Settings,
 * Sign-in); 5 passwords and 20 codes to start. Kept within safe limits whatever is saved.
 */
export async function signInTryLimits(): Promise<{ password: number; code: number }> {
  try {
    const s = await (await import("@/lib/settings")).getSettings();
    const n = (v: unknown, d: number, lo: number, hi: number) => {
      const x = Math.trunc(Number(v));
      return Number.isFinite(x) && x > 0 ? Math.min(hi, Math.max(lo, x)) : d;
    };
    return { password: n(s.signInPassTries, MAX_PASSWORD_FAILURES, 3, 20), code: n(s.signInCodeTriesPerDay, MAX_CODE_TRIES_PER_DAY, 5, 100) };
  } catch {
    return { password: MAX_PASSWORD_FAILURES, code: MAX_CODE_TRIES_PER_DAY };
  }
}
// Abraham's words (Nov 29, 2026, 3:16 PM correction of decision D9), exactly
const DAY_LIMIT_MESSAGE = "Too many tries. Please try again in 24 hours.";
const DAY_LOCKOUT = "login.code_day_lockout";
/**
 * Lift a lockout (Hark for Abraham, Dec 1, 2026): a Delivery login signs in by text code only, so a driver locked out
 * had no other way in for 24 hours. The Owner can lift it in Staff; the lift is saved per sign-in channel and the wrong
 * tries before it no longer count.
 */
const LOCKOUT_LIFTED = "login.code_lockout_lifted";
const CODE_WAYS = ["sms", "email"] as const;
async function latestOf(action: string, channel: string): Promise<Date | null> {
  const [l] = await db
    .select({ at: schema.auditLog.createdAt })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, action), eq(schema.auditLog.entityId, channel)))
    .orderBy(desc(schema.auditLog.createdAt))
    .limit(1);
  return l?.at ?? null;
}
/** The last lockout of this channel (D9: 24 hours from the lockout moment; only the code way is blocked), unless lifted. */
async function lastLockout(channel: string): Promise<Date | null> {
  const at = await latestOf(DAY_LOCKOUT, channel);
  if (!at) return null;
  const lifted = await latestOf(LOCKOUT_LIFTED, channel);
  return lifted && lifted >= at ? null : at;
}
/** When this staff member's code sign-in opens again (a 24-hour code lockout), or null when it is not locked. */
export async function codeLockedUntil(phone: string): Promise<Date | null> {
  let until: Date | null = null;
  for (const way of CODE_WAYS) {
    const at = await lastLockout(`${way}:${phone}`);
    const end = at ? new Date(at.getTime() + 24 * 3_600_000) : null;
    if (end && end > new Date() && (!until || end > until)) until = end;
  }
  return until;
}
/** The Owner lifts a staff member's sign-in lockout: the 24-hour code lockout and the password lockout. */
export async function liftSignInLockout(userId: number, byUserId: number | null): Promise<boolean> {
  const [u] = await db.select().from(adminUsers).where(eq(adminUsers.id, userId)).limit(1);
  if (!u) return false;
  const now = new Date();
  for (const way of CODE_WAYS) await db.insert(schema.auditLog).values({ userId: byUserId, action: LOCKOUT_LIFTED, entityType: "login_channel", entityId: `${way}:${u.phone}`, after: { staffUserId: userId }, createdAt: now });
  await db.update(adminUsers).set({ failedLogins: 0, lockedUntil: null }).where(eq(adminUsers.id, userId));
  await db.insert(schema.auditLog).values({ userId: byUserId, action: "staff.lockout_lifted", entityType: "admin_user", entityId: String(userId), after: { name: u.name, role: u.role }, createdAt: now });
  return true;
}
async function tooManyTriesToday(channel: string) {
  const at = await lastLockout(channel);
  return Boolean(at && Date.now() - at.getTime() < 24 * 3_600_000);
}
/** After a wrong code: the 20th wrong try in 24 hours (counted from the end of any earlier lockout) starts the lockout. */
async function lockIfTooManyTries(channel: string, userId: number | null) {
  const prev = await latestOf(DAY_LOCKOUT, channel);
  const lifted = await latestOf(LOCKOUT_LIFTED, channel); // tries before the Owner lifted a lockout no longer count
  const since = new Date(Math.max(Date.now() - 24 * 3_600_000, prev ? prev.getTime() : 0, lifted ? lifted.getTime() : 0));
  const r = await db.execute(sql`SELECT coalesce(sum(attempts), 0)::int AS n FROM login_codes WHERE channel = ${channel} AND created_at > ${since}`);
  const max = (await signInTryLimits()).code;
  if (Number((r.rows[0] as { n: number }).n) < max) return false;
  await db.insert(schema.auditLog).values({ userId, action: DAY_LOCKOUT, entityType: "login_channel", entityId: channel, after: { tries: max, hours: 24 }, createdAt: new Date() });
  return true;
}

/** Text a sign-in code. The reply never reveals whether the number has an account. */
export async function sendLoginCode(rawPhone: string): Promise<{ ok: boolean; message: string; devCode?: string }> {
  if (!smsLoginActive()) return { ok: false, message: SMS_LOGIN_NOT_ACTIVE };
  const staff = await staffForPhone(rawPhone);
  if (!staff) {
    await audit("login.code_unknown_number", null, { phone: toE164(rawPhone) });
    return { ok: true, message: GENERIC };
  }
  // item 64: a role the Owner took the texted code from gets the same reply, and nothing is sent
  if (!roleMayUse(staff.role, "text", await signInSettings())) {
    await audit("login.code_refused_way", staff.userId, { role: staff.role, by: "text" });
    return { ok: true, message: GENERIC };
  }
  // Rate limit per staff phone (not business-wide, so one person can't block everyone else's codes); the Owner's
  // remembered device has its own (Nov 29, 2026)
  const channel = deviceChannel(`sms:${staff.phone}`, await ownerDevice(staff));
  if (await tooManyTriesToday(channel)) {
    await audit("login.code_day_limit", staff.userId, { role: staff.role, by: "text" });
    return { ok: false, message: DAY_LIMIT_MESSAGE };
  }
  const recent = await db.execute(sql`SELECT COUNT(*)::int AS n FROM login_codes WHERE channel = ${channel} AND created_at > now() - interval '10 minutes'`);
  if ((recent.rows[0] as { n: number }).n >= (await signInNums()).codeSends) {
    await audit("login.code_limit", staff.userId, { role: staff.role, by: "text" });
    return { ok: false, message: "Too many codes requested. Please wait a few minutes." };
  }

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  const CODE_TTL_MIN = (await signInNums()).codeMinutes;
  await db.insert(loginCodes).values({ userId: staff.userId, channel, codeHash: hmac(code), expiresAt: new Date(Date.now() + CODE_TTL_MIN * 60_000) });
  const msg = await (await import("@/lib/sign-in-code-words")).loadCodeWords("signInCodeTextWords", code, CODE_TTL_MIN); // O-07
  const res = await sendSms(staff.phone, msg, { kind: "system", event: "login_code", log: false });
  await audit("login.code_sent", staff.userId, { role: staff.role, sent: res.sent });
  if (!res.sent) return { ok: false, message: res.error || "Could not send the code." };
  return { ok: true, message: GENERIC, devCode: res.dev ? code : undefined };
}

/**
 * Sign-in with Google (Abraham, Nov 16, 2026): only a Google account the Owner saved on an active staff member in
 * Admin > Staff. The email comes from Google itself (verified there), never from the browser.
 */
export async function googleLogin(googleEmail: string, trustDevice: boolean): Promise<{ ok: boolean; role?: Role }> {
  const email = googleEmail.trim().toLowerCase();
  const [u] = email ? await db.select().from(adminUsers).where(sql`lower(${adminUsers.googleEmail}) = ${email}`).limit(1) : [];
  if (!u || !u.active) {
    await audit("login.google_refused", u?.id ?? null, { reason: !u ? "not_set_up" : "inactive" });
    return { ok: false };
  }
  await startSession({ userId: u.id, role: u.role, name: u.name, phone: u.phone }, "google", trustDevice);
  return { ok: true, role: u.role };
}

async function startSession(staffIn: StaffUser, method: "sms_code" | "email_code" | "password" | "google" | "auth_app", trustDevice: boolean) {
  // The Owner (ADMIN_PHONE) becomes a real account on first sign-in, so the Owner can set a password and own history.
  let staff = staffIn;
  if (staff.role === "owner" && !staff.userId) {
    const [row] = await db.select().from(adminUsers).where(eq(adminUsers.phone, staff.phone)).limit(1);
    const owner = row ?? (await db.insert(adminUsers).values({ name: OWNER_FULL_NAME, phone: staff.phone, role: "owner", active: true }).returning())[0];
    staff = { ...staff, userId: owner.id };
  }
  const token = crypto.randomBytes(32).toString("base64url");
  // "Keep this device signed in" (Abraham, Nov 29, 2026, 12:15 AM): signed in until signed out or removed, when the
  // Owner allows it for this role (Admin settings); otherwise the normal 12 hours
  const { getSettings } = await import("@/lib/settings");
  const st = await getSettings();
  // keepSignedInOffice = the Secretary, keepSignedInDriver = delivery drivers; deep check A-07: a role made in
  // Staff > Roles may have its own choice (keepSignedInRoles), otherwise it follows its base switch as before
  const roleId = staff.userId && staff.role !== "owner" ? ((await db.select({ roleId: adminUsers.roleId }).from(adminUsers).where(eq(adminUsers.id, staff.userId)).limit(1))[0]?.roleId ?? null) : null;
  const allowed = (await import("@/lib/keep-signed-in")).keepAllowed(st as never, staff.role, roleId);
  const kept = trustDevice && Boolean(allowed);
  const kd = await import("@/lib/known-devices");
  const expiresAt = kept ? new Date(Date.now() + KEPT_YEARS * 365 * 86_400_000) : new Date(Date.now() + signInNumbers(st as unknown as Record<string, unknown>).sessionHours * 3_600_000);
  const h = await headers();
  const ua = h.get("user-agent")?.slice(0, 300) ?? null;
  const location = kd.requestLocation(h);
  // New plan WF-13-8: with two-step sign-in on and required for this person, the session waits for its second step
  const twoStepState = await (await import("@/lib/two-step")).stateForNewSession(staff).catch(() => null);
  await db.insert(adminSessions).values({ userId: staff.userId, method, tokenHash: hmac(token), expiresAt, userAgent: ua, twoStepState });
  // Remembered device (Nov 29, 2026): every successful sign-in remembers its computer or phone
  const known = staff.userId ? await kd.rememberDevice(staff.userId, ua, location).catch((e) => (console.error("could not remember the device", e), null)) : null;
  // The sign-in log (Abraham, Nov 20, 2026): kept after sign-out, with the sign-out time; and (Nov 29) about where,
  // kept signed in or not, and the device
  const [logged] = await db
    .insert(schema.signIns)
    .values({ userId: staff.userId, method, tokenHash: hmac(token), expiresAt, userAgent: ua, location, keptSignedIn: kept, deviceId: known?.device.id ?? null, newDevice: Boolean(known?.isNew) })
    .returning({ id: schema.signIns.id })
    .catch((e) => (console.error("could not log the sign-in", e), [] as { id: number }[]));
  if (staff.userId) await db.update(adminUsers).set({ lastLoginAt: new Date(), failedLogins: 0, lockedUntil: null }).where(eq(adminUsers.id, staff.userId));
  const jar = await cookies();
  // a kept session's cookie is kept fresh by the middleware (browsers end any cookie after 400 days)
  jar.set(SESSION_COOKIE, token, { httpOnly: true, secure: config.isProd(), sameSite: "lax", path: "/", ...(kept ? { maxAge: kd.COOKIE_DAYS * 86_400 } : { expires: expiresAt }) });
  if (kept) jar.set(kd.KEEP_COOKIE, "1", { httpOnly: true, secure: config.isProd(), sameSite: "lax", path: "/", maxAge: kd.COOKIE_DAYS * 86_400 });
  else jar.delete(kd.KEEP_COOKIE);
  await audit("login.success", staff.userId, { role: staff.role, method, kept, newDevice: Boolean(known?.isNew), location });
  if (known && !known.isNew && staff.role === "owner") await audit("login.remembered_device", staff.userId, { deviceId: known.device.id });
  if (known?.isNew && logged?.id) await kd.newDeviceAlert(logged.id).catch((e) => console.error("new-device alert failed", e));
}

export async function verifyLoginCode(rawPhone: string, code: string, trustDevice: boolean, via: "sms" | "email" = "sms"): Promise<{ ok: boolean; error?: string; role?: Role }> {
  const clean = code.replace(/\D/g, "");
  if (clean.length !== 6) return { ok: false, error: "Enter the 6-digit code." };
  const staff = await staffForPhone(rawPhone);
  if (!staff || !roleMayUse(staff.role, via === "email" ? "email" : "text", await signInSettings())) return { ok: false, error: "That code is not valid. Request a new one." };
  const [latest] = await db
    .select()
    .from(loginCodes)
    .where(and(eq(loginCodes.channel, deviceChannel(`${via}:${staff.phone}`, await ownerDevice(staff))), isNull(loginCodes.usedAt), gt(loginCodes.expiresAt, new Date())))
    .orderBy(desc(loginCodes.createdAt))
    .limit(1);
  if (!latest) return { ok: false, error: "That code expired. Request a new one." };
  // D9: during the 24-hour lockout no code is checked (only the code way; password and Google sign-in stay open)
  if (await tooManyTriesToday(latest.channel)) return { ok: false, error: DAY_LIMIT_MESSAGE };
  // Code audit L7 (Nov 24, 2026): the try is counted in one step that also checks the limit, so guesses sent at the
  // same moment can never get past 5 tries
  const counted = await db
    .update(loginCodes)
    .set({ attempts: sql`${loginCodes.attempts} + 1` })
    .where(and(eq(loginCodes.id, latest.id), sql`${loginCodes.attempts} < ${(await signInNums()).codeTries}`, isNull(loginCodes.usedAt)))
    .returning({ id: loginCodes.id });
  if (!counted.length) {
    await audit("login.code_locked", staff.userId, { role: staff.role });
    return { ok: false, error: "Too many attempts. Request a new code." };
  }
  if (!safeEqual(hmac(clean), latest.codeHash)) {
    await audit("login.code_failed", staff.userId, { role: staff.role });
    if (await lockIfTooManyTries(latest.channel, staff.userId)) return { ok: false, error: DAY_LIMIT_MESSAGE };
    return { ok: false, error: "Incorrect code. Try again." };
  }
  // The code works once, even if two correct tries arrive together
  const used = await db.update(loginCodes).set({ usedAt: new Date() }).where(and(eq(loginCodes.id, latest.id), isNull(loginCodes.usedAt))).returning({ id: loginCodes.id });
  if (!used.length) return { ok: false, error: "That code was already used. Request a new one." };
  await startSession(staff, via === "email" ? "email_code" : "sms_code", trustDevice);
  return { ok: true, role: staff.role };
}

/** Password sign-in: Owner and Secretary only (Delivery is refused here, not just hidden in the form). */
export async function passwordLogin(rawPhone: string, password: string, trustDevice: boolean): Promise<{ ok: boolean; error?: string; role?: Role }> {
  const generic = "Phone number or password is not correct.";
  const phone = toE164(rawPhone);
  const [u] = phone ? await db.select().from(adminUsers).where(eq(adminUsers.phone, phone)).limit(1) : [];
  if (!u || !u.active || !u.passwordHash) {
    await audit("login.password_failed", u?.id ?? null, { reason: !u ? "unknown" : !u.active ? "inactive" : "no_password" });
    return { ok: false, error: generic };
  }
  // item 64: which roles may use a password is the Owner's choice (Staff page); today only delivery cannot
  if (!roleMayUse(u.role, "password", await signInSettings())) {
    await audit("login.password_refused_delivery", u.id, { role: u.role });
    return { ok: false, error: u.role === "delivery" ? "Delivery accounts sign in with a texted code." : "This account signs in with a code." };
  }
  // The Owner's remembered device (Abraham, Nov 29, 2026, 12:14 AM): never locked by wrong tries from elsewhere; its own
  // 5 tries (used up before the compare, as below), then 15 minutes
  const dev = await ownerDevice({ role: u.role, userId: u.id });
  if (dev) {
    const { useDeviceTry, lockDeviceIfDue } = await import("@/lib/known-devices");
    if (!(await useDeviceTry(dev.id))) {
      await audit("login.device_locked", u.id, { deviceId: dev.id });
      return { ok: false, error: `${generic} Too many tries: try again later or use a texted code.` };
    }
    if (!(await bcrypt.compare(password, u.passwordHash))) {
      await lockDeviceIfDue(dev.id);
      await audit("login.password_failed", u.id, { deviceId: dev.id, remembered: true });
      return { ok: false, error: generic };
    }
    if (u.lockedUntil && u.lockedUntil > new Date()) await audit("login.remembered_device_during_lockout", u.id, { deviceId: dev.id });
    await startSession({ userId: u.id, role: u.role, name: u.name, phone: u.phone }, "password", trustDevice);
    return { ok: true, role: u.role };
  }
  if (u.lockedUntil && u.lockedUntil > new Date()) {
    await audit("login.password_locked", u.id, {});
    return { ok: false, error: `${generic} Too many tries: try again later or use a texted code.` };
  }
  // Deep check 06:00 M21: a try is used up BEFORE the password is compared (a lock that has run out starts the count
  // again). In a burst of guesses only the first 5 are compared at all; every later one gets the same "Too many tries"
  // answer whatever it is, so the answers never tell which guess was right. A right password resets the count.
  const [c] = await db
    .update(adminUsers)
    .set({
      failedLogins: sql`CASE WHEN ${adminUsers.lockedUntil} IS NOT NULL AND ${adminUsers.lockedUntil} <= now() THEN 1 ELSE ${adminUsers.failedLogins} + 1 END`,
      lockedUntil: sql`CASE WHEN ${adminUsers.lockedUntil} <= now() THEN NULL ELSE ${adminUsers.lockedUntil} END`,
    })
    .where(eq(adminUsers.id, u.id))
    .returning({ failures: adminUsers.failedLogins, lockedUntil: adminUsers.lockedUntil });
  const failures = c?.failures ?? u.failedLogins + 1;
  const maxFailures = (await signInTryLimits()).password;
  if ((c?.lockedUntil && c.lockedUntil > new Date()) || failures > maxFailures) {
    // Deep check 11-28 N3: past the 5 tries with no lock written (the try that reached 5 stopped before writing it), the
    // lock is written now, so it runs out by itself after the usual minutes instead of refusing passwords for good
    if (!c?.lockedUntil) await db.update(adminUsers).set({ lockedUntil: new Date(Date.now() + (await signInNums()).lockMinutes * 60_000) }).where(and(eq(adminUsers.id, u.id), isNull(adminUsers.lockedUntil)));
    await audit("login.password_locked", u.id, { failures });
    return { ok: false, error: `${generic} Too many tries: try again later or use a texted code.` };
  }
  if (!(await bcrypt.compare(password, u.passwordHash))) {
    // Deep check B2: counted in the database in one step (above), so guesses sent at the same moment all count
    const lock = failures >= maxFailures ? new Date(Date.now() + (await signInNums()).lockMinutes * 60_000) : null;
    if (lock) await db.update(adminUsers).set({ lockedUntil: lock }).where(eq(adminUsers.id, u.id));
    await audit(lock ? "login.locked" : "login.password_failed", u.id, { failures });
    return { ok: false, error: lock ? `${generic} Too many tries: try again later or use a texted code.` : generic };
  }
  // Deep check B2: a right password never gets in once guesses checked at the same time have locked the account
  const [fresh] = await db.select({ lockedUntil: adminUsers.lockedUntil }).from(adminUsers).where(eq(adminUsers.id, u.id)).limit(1);
  if (fresh?.lockedUntil && fresh.lockedUntil > new Date()) {
    await audit("login.password_locked", u.id, {});
    return { ok: false, error: `${generic} Too many tries: try again later or use a texted code.` };
  }
  await startSession({ userId: u.id, role: u.role, name: u.name, phone: u.phone }, "password", trustDevice);
  return { ok: true, role: u.role };
}

/**
 * Decided item A35 (Off): sign in with the 6-digit code from an authenticator app the person set up under My Account.
 * Owner and Secretary only (Delivery signs in by text code, as decided). Wrong codes count against the same tries and
 * lock as the password.
 */
export async function authAppLogin(rawPhone: string, code: string, trustDevice: boolean): Promise<{ ok: boolean; error?: string; role?: Role }> {
  const generic = "That code is not correct.";
  const aa = await import("@/lib/auth-app");
  const { getSettings } = await import("@/lib/settings");
  if (!aa.authAppOn((await getSettings()) as unknown as Record<string, unknown>)) return { ok: false, error: "Authenticator app sign-in is off." };
  const phone = toE164(rawPhone);
  const [u] = phone ? await db.select().from(adminUsers).where(eq(adminUsers.phone, phone)).limit(1) : [];
  if (!u || !u.active || !aa.authAppRole(u.role) || (await aa.authAppState(u.id)) !== "on") {
    await audit("login.auth_app_failed", u?.id ?? null, { reason: !u ? "unknown" : !u.active ? "inactive" : !aa.authAppRole(u.role) ? "role" : "not_set_up" });
    return { ok: false, error: generic };
  }
  // the same try counter as the password, used up before the code is checked
  const [c] = await db
    .update(adminUsers)
    .set({
      failedLogins: sql`CASE WHEN ${adminUsers.lockedUntil} IS NOT NULL AND ${adminUsers.lockedUntil} <= now() THEN 1 ELSE ${adminUsers.failedLogins} + 1 END`,
      lockedUntil: sql`CASE WHEN ${adminUsers.lockedUntil} <= now() THEN NULL ELSE ${adminUsers.lockedUntil} END`,
    })
    .where(eq(adminUsers.id, u.id))
    .returning({ failures: adminUsers.failedLogins, lockedUntil: adminUsers.lockedUntil });
  const maxFailures = (await signInTryLimits()).password;
  if ((c?.lockedUntil && c.lockedUntil > new Date()) || (c?.failures ?? 0) > maxFailures) {
    if (!c?.lockedUntil) await db.update(adminUsers).set({ lockedUntil: new Date(Date.now() + (await signInNums()).lockMinutes * 60_000) }).where(and(eq(adminUsers.id, u.id), isNull(adminUsers.lockedUntil)));
    await audit("login.auth_app_locked", u.id, {});
    return { ok: false, error: `${generic} Too many tries: try again later or use a texted code.` };
  }
  if (!(await aa.checkAuthAppCode(u.id, code))) {
    if ((c?.failures ?? 0) >= maxFailures) await db.update(adminUsers).set({ lockedUntil: new Date(Date.now() + (await signInNums()).lockMinutes * 60_000) }).where(eq(adminUsers.id, u.id));
    await audit("login.auth_app_failed", u.id, { failures: c?.failures ?? null });
    return { ok: false, error: generic };
  }
  await startSession({ userId: u.id, role: u.role, name: u.name, phone: u.phone }, "auth_app", trustDevice);
  return { ok: true, role: u.role };
}

export async function hashPassword(pw: string) {
  // deep check A-29 (Dec 2, 2026): the shortest password comes from Admin (Staff > Sign-In Rules); never below 10
  const min = Math.max(MIN_PASSWORD_LENGTH, await (await import("@/lib/sign-in-rules")).passwordMinimum().catch(() => MIN_PASSWORD_LENGTH));
  if (pw.length < min) throw new Error(`Passwords need at least ${min} characters.`);
  return bcrypt.hash(pw, 12);
}

export async function getSession() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const [s] = await db
    .select()
    .from(adminSessions)
    .where(and(eq(adminSessions.tokenHash, hmac(token)), gt(adminSessions.expiresAt, new Date())))
    .limit(1);
  if (!s) return null;
  // O-06: a kept device unused for the days set in All Settings (keptDeviceIdleDays; blank = never) is signed out
  const { keptIdleCheck } = await import("@/lib/kept-idle");
  if ((await keptIdleCheck(s)) === "ended") return null;
  return s;
}

/** The signed-in staff member (role checked against the current account, so deactivation takes effect at once). */
export async function currentStaff(): Promise<(StaffUser & { sessionId: number }) | null> {
  const s = await getSession();
  if (!s) return null;
  if (s.twoStepState && process.env.TWO_STEP_OFF !== "1") return null; // new plan WF-13-8: not signed in until the second step is done (/admin/two-step); TWO_STEP_OFF=1 is the emergency way back in
  if (!s.userId) return { userId: null, role: "owner", name: OWNER_FULL_NAME, phone: toE164(config.adminPhone()) ?? "", sessionId: s.id };
  const [u] = await db.select().from(adminUsers).where(eq(adminUsers.id, s.userId)).limit(1);
  if (!u?.active) return null;
  // New plan WF-13-6: an account whose access ended is signed out at once (only while the switch supportAccessOn is on)
  if (u.accessExpiresAt && u.accessExpiresAt <= new Date() && (await (await import("@/lib/staff-access")).supportAccessOn())) {
    await revokeSessions(u.id);
    return null;
  }
  // O3: "last active" for the Staff page (switch staffLastActiveOn, off by default); at most one write per 5 minutes
  const role = await workingRole(u.id, u.role);
  // O8 (adminIpAllowList, blank = today): the Secretary only from the allowed internet addresses (never the Owner or drivers)
  if (!(await (await import("@/lib/ip-allow")).staffIpOk(role).catch(() => true))) return null;
  await (await import("@/lib/last-active")).touchLastActive(u.id, u.lastActiveAt ?? null).catch(() => undefined);
  return { userId: u.id, role, name: u.name, phone: u.phone, sessionId: s.id };
}

/**
 * Roles and permissions (Abraham, Dec 1, 2026): what the rest of Admin reads as the person's role follows what the
 * Owner ticked for them (a role with screens beyond Deliveries and Tasks works like Secretary, else like Delivery).
 */
async function workingRole(userId: number, saved: Role): Promise<Role> {
  if (saved === "owner") return saved;
  try {
    const { permsFor } = await import("@/lib/staff-perms");
    const { baseFor } = await import("@/lib/permissions");
    const p = await permsFor({ userId, role: saved });
    return p ? baseFor(p) : saved;
  } catch {
    return saved;
  }
}

/** The Admin address being opened (set by the middleware), or null. */
async function adminPath(): Promise<string | null> {
  try {
    return (await headers()).get("x-admin-path");
  } catch {
    return null;
  }
}

const isRedirect = (e: unknown) => String((e as { digest?: unknown })?.digest ?? "").startsWith("NEXT_REDIRECT");

/**
 * The section gate (roles and permissions): for anyone but the Owner, true = the Owner ticked this screen for them,
 * false = not (they are sent to their own first screen), null = not a ticked screen (the older role rules decide).
 */
async function sectionGate(s: StaffUser, ownerPage: boolean, at?: string): Promise<boolean | null> {
  if (s.role === "owner") return null;
  try {
    const { pathAllowed, homeOf } = await import("@/lib/staff-perms");
    const ok = await pathAllowed(s, at ?? (await adminPath()), ownerPage);
    if (ok === false) redirect(await homeOf(s));
    await readOnlyGate(s);
    return ok;
  } catch (e) {
    if (isRedirect(e)) throw e;
    if (e instanceof Error && e.name === "ReadOnlyError") throw e;
    return null;
  }
}

/** Feature register A599 (readOnlyUsersOn, Off = today): a look-only sign-in's button presses are refused here. */
async function readOnlyGate(s: StaffUser): Promise<void> {
  if (!(await isButtonPress())) return;
  const { readOnlyUsersOn, readOnlyRefusal, ReadOnlyError } = await import("@/lib/read-only-users");
  if (!readOnlyUsersOn((await (await import("@/lib/settings")).getSettings()) as Record<string, unknown>)) return;
  const { permsFor } = await import("@/lib/staff-perms");
  const no = readOnlyRefusal(true, await permsFor(s), true);
  if (no) {
    const err = new ReadOnlyError(no);
    err.name = "ReadOnlyError";
    throw err;
  }
}

export function homeFor(role: Role) {
  return role === "delivery" ? "/admin/deliveries" : role === "secretary" ? "/admin/calendar" : "/admin";
}

/** Where someone who is not fully signed in goes: the second step when their sign-in waits for it, else sign-in. */
async function signInPage(): Promise<string> {
  const s = await getSession().catch(() => null);
  return s?.twoStepState && process.env.TWO_STEP_OFF !== "1" ? "/admin/two-step" : "/admin/login";
}

/** Owner or Secretary (booking tools). Delivery accounts are sent to their delivery screen. */
export async function requireAdmin() {
  const s = await currentStaff();
  if (!s) redirect(await signInPage());
  if (s.role === "delivery") redirect("/admin/deliveries");
  await sectionGate(s, false);
  return s;
}

/**
 * Owner only (settings, staff, catalog, hotline prompts, finances). Someone else gets in only on a screen that was the
 * Owner's alone and that the Owner ticked for them (Admin > Staff > Roles).
 * `at` is the Admin address the page or button belongs to (deep check A-02, Dec 3, 2026): it is judged by that
 * address, never by the page a post came from, so a tick for one Owner screen opens only that screen's buttons.
 * An address that is no ticked section (OWNER_ONLY) stays the Owner's alone.
 */
/** Decided item A3: the Secretary may view All Settings (read only) while the Owner's switch is on. */
export async function configSecretaryView(): Promise<boolean> {
  try {
    return ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).configSecretaryReadOnly === true;
  } catch {
    return false;
  }
}

export async function requireOwner(at: string) {
  const s = await currentStaff();
  if (!s) redirect(await signInPage());
  if (s.role === "owner") return s;
  // decided item A3 (Nov 28, 2026): All Settings is the Owner's (the decision). The alternative, a read-only view for the
  // Secretary (configSecretaryReadOnly, Off): they may open All Settings and look; every button there is refused.
  if (s.role === "secretary" && at === "/admin/config" && (await configSecretaryView())) {
    if (!(await isButtonPress())) return s;
    redirect(homeFor(s.role));
  }
  if (s.role !== "delivery" && (await sectionGate(s, true, at)) === true) {
    // deep check A-01 (Dec 3, 2026): on an Owner screen the Owner ticked for them, a button that changes something live
    // (a server action) also needs the "Approve settings" tick; without it the screen is view only
    if (!(await isButtonPress())) return s;
    const { can } = await import("@/lib/staff-perms");
    if (await can(s, "action:approveSettings")) return s;
  }
  redirect(homeFor(s.role));
}

/** A button press (a Next.js server action post), as opposed to opening a page. */
async function isButtonPress(): Promise<boolean> {
  try {
    return Boolean((await headers()).get("next-action"));
  } catch {
    return false;
  }
}

/** Any of the given roles. */
export async function requireStaff(roles: Role[]) {
  const s = await currentStaff();
  if (!s) redirect(await signInPage());
  if (!roles.includes(s.role)) redirect(homeFor(s.role));
  await sectionGate(s, false);
  return s;
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await db.delete(adminSessions).where(eq(adminSessions.tokenHash, hmac(token)));
    await db.update(schema.signIns).set({ signedOutAt: new Date(), endReason: "signed_out" }).where(and(eq(schema.signIns.tokenHash, hmac(token)), isNull(schema.signIns.signedOutAt)));
  }
  jar.delete(SESSION_COOKIE);
  jar.delete("hup_keep"); // the remembered device cookie stays: the device is still known after signing out
}

/** Revoke every session for a staff member (deactivation, password reset). */
export async function revokeSessions(userId: number) {
  await db.delete(adminSessions).where(eq(adminSessions.userId, userId));
  await db.update(schema.signIns).set({ signedOutAt: new Date(), endReason: "revoked" }).where(and(eq(schema.signIns.userId, userId), isNull(schema.signIns.signedOutAt), gt(schema.signIns.expiresAt, new Date())));
}

/**
 * My account: Owner and Secretary set or change their own password. Changing an existing password needs the current
 * one; setting the first password needs a sign-in from the last 15 minutes. Delivery accounts use text codes only.
 */
export async function setOwnPassword(current: string, next: string): Promise<{ ok: boolean; message: string }> {
  const me = await currentStaff();
  if (!me?.userId) return { ok: false, message: "Please sign in again." };
  if (!roleMayUse(me.role, "password", await signInSettings())) return { ok: false, message: "Delivery accounts sign in with a texted code only." };
  const [u] = await db.select().from(adminUsers).where(eq(adminUsers.id, me.userId)).limit(1);
  if (!u) return { ok: false, message: "Account not found." };
  if (u.passwordHash) {
    if (!(await bcrypt.compare(current, u.passwordHash))) {
      await audit("account.password_change_failed", u.id, {});
      return { ok: false, message: "Your current password isn't right." };
    }
  } else {
    const [sess] = await db.select().from(adminSessions).where(eq(adminSessions.id, me.sessionId)).limit(1);
    if (!sess || Date.now() - sess.createdAt.getTime() > 15 * 60_000) return { ok: false, message: "For your first password, sign in again with a code, then set it within 15 minutes." };
  }
  let hash: string;
  try {
    hash = await hashPassword(next);
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  await db.update(adminUsers).set({ passwordHash: hash, passwordSetAt: new Date(), failedLogins: 0, lockedUntil: null }).where(eq(adminUsers.id, u.id));
  // Deep check Nov 29 U16: a changed password signs out every other device of this account (as the Owner's reset of a
  // staff password does); this device stays signed in, so a stolen session no longer outlives the new password
  const gone = u.passwordHash
    ? await db.delete(adminSessions).where(and(eq(adminSessions.userId, u.id), ne(adminSessions.id, me.sessionId))).returning({ tokenHash: adminSessions.tokenHash })
    : [];
  if (gone.length) await db.update(schema.signIns).set({ signedOutAt: new Date(), endReason: "revoked" }).where(and(inArray(schema.signIns.tokenHash, gone.map((g) => g.tokenHash)), isNull(schema.signIns.signedOutAt)));
  await audit(u.passwordHash ? "account.password_changed" : "account.password_set", u.id, gone.length ? { otherDevicesSignedOut: gone.length } : {});
  return { ok: true, message: "Password saved. You can now sign in with your phone number and password." };
}

/**
 * Deep check Nov 29 03:00 T15: "Keep this device signed in" turned off for a role ends that role's kept sign-ins too
 * (the switch's words: off = each sign-in lasts the normal 12 hours): each one now ends 12 hours after it started
 * (at once when that is past), and the sign-in log shows the new end. Returns how many were shortened.
 */
export async function shortenKeptSessions(role: Role, now = new Date()): Promise<number> {
  const users = (await db.select({ id: schema.adminUsers.id }).from(schema.adminUsers).where(eq(schema.adminUsers.role, role))).map((u) => u.id);
  return shortenKeptSessionsOf(users, now);
}

/** Deep check A-07: the same for the people of one role made in Staff > Roles. */
export async function shortenKeptSessionsOfRole(roleId: number, now = new Date()): Promise<number> {
  const users = (await db.select({ id: schema.adminUsers.id }).from(schema.adminUsers).where(eq(schema.adminUsers.roleId, roleId))).map((u) => u.id);
  return shortenKeptSessionsOf(users, now);
}

async function shortenKeptSessionsOf(users: number[], now: Date): Promise<number> {
  if (!users.length) return 0;
  const hours = sql.raw(`interval '${Math.trunc(signInNumbers(await signInSettings()).sessionHours)} hours'`);
  const at = now.toISOString();
  const ids = sql.join(users.map((u) => sql`${u}`), sql`, `);
  const r = await db.execute(
    sql`UPDATE admin_sessions SET expires_at = LEAST(expires_at, GREATEST(created_at + ${hours}, ${at}::timestamptz)) WHERE user_id IN (${ids}) AND expires_at > ${at}::timestamptz + ${hours} RETURNING token_hash`,
  );
  const hashes = (r.rows as { token_hash: string }[]).map((x) => x.token_hash);
  if (hashes.length)
    await db.execute(
      sql`UPDATE sign_ins SET expires_at = LEAST(expires_at, GREATEST(signed_in_at + ${hours}, ${at}::timestamptz)) WHERE token_hash IN (${sql.join(hashes.map((h) => sql`${h}`), sql`, `)})`,
    );
  return hashes.length;
}
