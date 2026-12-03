import { codeSwitch } from "@/lib/code-switches";
import { TZ as BUSINESS_TZ } from "@/lib/dates";
import bcrypt from "bcryptjs";
import { and, desc, eq, gt } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { config } from "@/lib/config";
import { sendEmail } from "@/lib/notify";
import { formatPhone } from "@/lib/phone";

/**
 * Staff voicemail access from any phone (Abraham, Nov 13 and Nov 15, 2026). Only from the general voicemail (main menu
 * key 9): while its greeting plays, star 7 4, pressed without a pause of 3 seconds or more (never announced), asks
 * for the password. Then each box by its number, or 0 to call a customer out from (845) 777-7585. 3 wrong tries end the call and lock access for 15 minutes; the Owner
 * gets an email about every lockout. Live since Abraham approved it (Nov 16, 2026). Calling out (key 0, and calling
 * a message back) stays off on the live line until he approves the call-out price (CALL_OUT_LIVE_APPROVED).
 */
export const VM_ACCESS_LIVE_APPROVED = true;
/** Key 0 call-out and "call this person back" from (845) 777-7585: off on the live line until Abraham approves the price. */
export const CALL_OUT_LIVE_APPROVED = false;
/** Hotline deep check A item 13 (Abraham, Dec 1, 2026): no default password; access is refused until one is set. */
export const VM_ACCESS_KEYS = "*74";
/** Seconds allowed between the keys of star 7 4. */
export const VM_ACCESS_KEY_GAP = 3;
export const VM_PIN_TRIES = 3;
export const VM_LOCK_MINUTES = 15;
/**
 * Deep check 0300 item 20 (Nov 29, 2026): 3 wrong tries every 15 minutes still allowed about 288 guesses a day. The
 * third lockout within 24 hours locks for 24 hours (the caller hears the same locked line; the Owner is emailed).
 */
export const VM_LONG_LOCK_AFTER = 3;
export const VM_LONG_LOCK_HOURS = 24;
/** Call-backs show the business number (a verified caller ID in Twilio). */
export const CALLBACK_CALLER_ID = "+18457777585";

const PIN_KEY = "vm_access_pin_hash";

/**
 * New plan 9A item 10 (Abraham, Dec 2, 2026): the access code, the gap between its keys, the wrong tries and the lock
 * minutes from Admin (defaults: star 7 4, 3 seconds, 3 tries, 15 minutes). Tries stay between 1 and 5.
 */
export function vmAccessCode(settings: Record<string, unknown>): string {
  const v = String(settings.phoneVmAccessCode ?? "").trim();
  return /^\*[0-9]{1,4}$/.test(v) ? v : VM_ACCESS_KEYS;
}
export async function vmAccessRules(): Promise<{ code: string; gap: number; tries: number; lockMinutes: number }> {
  const { getSettings } = await import("@/lib/settings");
  const { timerValues } = await import("@/lib/ivr/timers");
  const st = (await getSettings()) as Record<string, unknown>;
  const t = timerValues(st);
  return { code: vmAccessCode(st), gap: t.timerVmAccessGap, tries: t.timerVmPinTries, lockMinutes: t.timerVmLockMinutes };
}

export function vmAccessActive(env: Record<string, string | undefined> = process.env) {
  return codeSwitch("vm_access", VM_ACCESS_LIVE_APPROVED) || env.VERCEL_ENV !== "production";
}

export function callOutActive(env: Record<string, string | undefined> = process.env) {
  return codeSwitch("vm_call_out", CALL_OUT_LIVE_APPROVED) || env.VERCEL_ENV !== "production";
}

export function validPin(pin: string) {
  return /^\d{4,8}$/.test(pin);
}

/** Owner sets or changes the PIN in Admin. Only the bcrypt hash is stored. */
export async function setVmPin(pin: string, userId: number | null) {
  if (!validPin(pin)) throw new Error("The PIN must be 4 to 8 digits.");
  const value = await bcrypt.hash(pin, 10);
  await db
    .insert(schema.appSettings)
    .values({ key: PIN_KEY, value, updatedBy: userId })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedAt: new Date(), updatedBy: userId } });
}

async function pinHash(): Promise<string | null> {
  const [r] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, PIN_KEY)).limit(1);
  return typeof r?.value === "string" && r.value ? r.value : null;
}

export async function vmPinSet() {
  return Boolean(await pinHash());
}

export async function checkVmPin(pin: string) {
  const h = await pinHash();
  if (!h) return false; // item 13: no default password (1234 no longer works)
  return Boolean(pin && (await bcrypt.compare(pin, h)));
}

export async function logVmAccess(callSid: string | null, from: string | null, result: "ok" | "wrong_pin" | "locked" | "refused_locked" | "no_pin" | "pin_changed") {
  await db.insert(schema.vmAccessLog).values({ callSid, fromNumber: from, result });
}

/** When access is locked (the last lockout was under 15 minutes ago, or 3 lockouts within a day: 24 hours), until when. */
export async function vmLockedUntil(now = new Date()): Promise<Date | null> {
  // a PIN set since (in Admin or by phone) clears the earlier lockouts: the Owner can always unlock
  const [reset] = await db.select({ at: schema.vmAccessLog.createdAt }).from(schema.vmAccessLog).where(eq(schema.vmAccessLog.result, "pin_changed")).orderBy(desc(schema.vmAccessLog.createdAt)).limit(1);
  const dayAgo = new Date(now.getTime() - VM_LONG_LOCK_HOURS * 3_600_000);
  const day = reset && reset.at > dayAgo ? reset.at : dayAgo;
  const locks = await db
    .select({ at: schema.vmAccessLog.createdAt })
    .from(schema.vmAccessLog)
    .where(and(eq(schema.vmAccessLog.result, "locked"), gt(schema.vmAccessLog.createdAt, day)))
    .orderBy(desc(schema.vmAccessLog.createdAt));
  if (locks.length >= VM_LONG_LOCK_AFTER) return new Date(locks[0].at.getTime() + VM_LONG_LOCK_HOURS * 3_600_000);
  const { lockMinutes } = await vmAccessRules();
  const since15 = new Date(now.getTime() - lockMinutes * 60_000);
  const since = since15 > day ? since15 : day;
  const [r] = await db
    .select()
    .from(schema.vmAccessLog)
    .where(and(eq(schema.vmAccessLog.result, "locked"), gt(schema.vmAccessLog.createdAt, since)))
    .orderBy(desc(schema.vmAccessLog.createdAt))
    .limit(1);
  return r ? new Date(r.createdAt.getTime() + lockMinutes * 60_000) : null;
}

/** 3 wrong tries: lock for 15 minutes and email the Owner. */
export async function lockVmAccess(callSid: string | null, from: string | null, now = new Date()) {
  await logVmAccess(callSid, from, "locked");
  const until = await vmLockedUntil(now);
  const long = Boolean(until && until.getTime() - now.getTime() > 3_600_000);
  const to = config.adminEmail();
  if (!to) return;
  const when = now.toLocaleString("en-US", { timeZone: BUSINESS_TZ, dateStyle: "medium", timeStyle: "short" });
  const rules = await vmAccessRules();
  await sendEmail(
    to,
    "Hup Up Attractions: voicemail access locked",
    `Someone entered a wrong voicemail PIN ${rules.tries} times on the hotline.\n\nCalling from: ${from ? formatPhone(from) : "withheld number"}\nTime: ${when}\n\nVoicemail access by phone is locked for ${long ? `${VM_LONG_LOCK_HOURS} hours (${VM_LONG_LOCK_AFTER} lockouts within a day; setting the PIN again in Admin > Voicemail unlocks it)` : `${rules.lockMinutes} minutes`}. Every sign-in is listed in Admin > Voicemail.`,
  ).catch((e) => console.error("[vm access] lockout email failed:", e));
}

/** Password changed by phone: the Owner is emailed (the password itself is never sent or logged). */
export async function vmPinChangedByPhone(callSid: string | null, from: string | null, pin: string, now = new Date()) {
  await setVmPin(pin, null);
  await logVmAccess(callSid, from, "pin_changed");
  const to = config.adminEmail();
  if (!to) return;
  const when = now.toLocaleString("en-US", { timeZone: BUSINESS_TZ, dateStyle: "medium", timeStyle: "short" });
  await sendEmail(
    to,
    "Hup Up Attractions: voicemail password changed",
    `The voicemail password was changed by phone.\n\nCalling from: ${from ? formatPhone(from) : "withheld number"}\nTime: ${when}\n\nIf this was not you, set a new password in Admin > Voicemail.`,
  ).catch((e) => console.error("[vm access] password change email failed:", e));
}

export async function recentVmAccess(limit = 50) {
  return db.select().from(schema.vmAccessLog).orderBy(desc(schema.vmAccessLog.createdAt)).limit(limit);
}

/**
 * Box chosen by its number on the keypad (Abraham, Nov 15, 2026): each extension's own number (extension 3 is main
 * menu key 4), 8 schools and corporate, 9 general voicemail, 1 the main box. 0 is no longer a box: it calls out.
 */
export const BOX_BY_NUMBER: Record<string, string> = { "1": "0", "2": "2", "3": "4", "5": "5", "6": "6", "8": "8", "9": "9" };

/** A number typed by staff to call out: 10 digits (or 1 and 10 digits), US or Canada, never 900 or 976. */
export function callOutNumber(digits: string | null | undefined): string | null {
  const d = (digits ?? "").replace(/\D/g, "");
  const ten = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return ten.length === 10 ? callbackNumber(`+1${ten}`) : null;
}

/**
 * Hotline A item 16 (Dec 2026): +1 area codes that are NOT the US or Canada (the Caribbean and Bermuda share +1; a call
 * there is international and often a toll scam). US territories (Puerto Rico, the Virgin Islands, Guam) stay allowed.
 */
export const NON_US_CANADA_AREA_CODES = new Set([
  "242", "246", "264", "268", "284", "345", "441", "473", "649", "658", "664", "721", "758", "767", "784", "809", "829", "849", "868", "869", "876",
]);

/** A number we may dial back: US or Canada, never premium 900 or 976, never a Caribbean or Bermuda +1 number. */
export function callbackNumber(from: string | null | undefined): string | null {
  if (!from || !/^\+1[2-9]\d{2}[2-9]\d{6}$/.test(from)) return null;
  if (/^\+1(900|976)/.test(from)) return null;
  if (NON_US_CANADA_AREA_CODES.has(from.slice(2, 5))) return null;
  return from;
}
