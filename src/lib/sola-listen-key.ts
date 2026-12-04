import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * The Sola listening helper's key, changed by itself (Abraham, Dec 3, 2026, P1 item 3): every solaListenKeyDays days
 * (45 to start, Admin), and at once with the Owner's "Change key now" button. Nothing depends on Claude or Hark.
 *
 * How (free, no downtime, nothing to update in Cloudflare): the key is HMAC(master, "sola-listen-rotation:<version>"),
 * where master is SOLA_LISTEN_KEY in Vercel (or AUTH_SECRET when that is not set) and <version> is a random value kept
 * in our database. The database alone never reveals the key. Changing the key = a new random version; the old one
 * stays accepted for OLD_KEY_GRACE_MS so calls already on the line keep working. The Cloudflare helper holds no copy:
 * it asks our site whether a stream's key is good (verifyListenKey), so a change needs nothing done in Cloudflare.
 * Each try's key (in the stream address) is HMAC(key, "sola-listen:<try>"), as before.
 */
const STATE = "sola-listen-key-state";
export const OLD_KEY_GRACE_MS = 2 * 3600_000;
type Old = { version: string; until: number };
// "previous" was one key; it is now every older key still inside its grace time (a second change within 2 hours must
// not cut off the calls on the key before it). An old single entry is read as a list of one.
type State = { version: string; since: number; previous: Old[] | Old | null };
const olds = (st: State, now: number): Old[] => (Array.isArray(st.previous) ? st.previous : st.previous ? [st.previous] : []).filter((p) => p.until > now);

/** P1 item 4 (audit): hours the old key still works after a change (Admin, 2 to start, 1 to 24). */
export function graceMs(s: Record<string, unknown>): number {
  const n = Number(String(s.solaListenKeyGraceHours ?? "2").trim());
  return (Number.isInteger(n) && n >= 1 && n <= 24 ? n : 2) * 3600_000;
}

export function keyDays(s: Record<string, unknown>): number {
  const n = Number(String(s.solaListenKeyDays ?? "45").trim());
  return Number.isInteger(n) && n >= 1 && n <= 365 ? n : 45;
}

function master(env: Record<string, string | undefined> = process.env): string | null {
  const k = env.SOLA_LISTEN_KEY;
  if (k && k.length >= 24) return k;
  const a = env.AUTH_SECRET;
  if (a && a.length >= 24) return a;
  if (env.NODE_ENV === "production" || env.VERCEL_ENV === "production") return null;
  return a || "dev-secret-for-tests-only-000";
}

const keyOf = (m: string, version: string) => createHmac("sha256", m).update(`sola-listen-rotation:${version}`).digest("hex");
const tryKeyOf = (key: string, attemptId: number) => createHmac("sha256", key).update(`sola-listen:${attemptId}`).digest("hex").slice(0, 32);

async function readState(): Promise<State | null> {
  const r = (await db.execute(sql`SELECT value FROM app_settings WHERE key = ${STATE}`)).rows[0] as { value: unknown } | undefined;
  if (!r) return null;
  return (typeof r.value === "string" ? JSON.parse(r.value) : r.value) as State;
}

/** The state, made once (the first key) when there is none. */
export async function keyState(now = Date.now()): Promise<State> {
  const st = await readState();
  if (st) return st;
  const first: State = { version: randomBytes(16).toString("hex"), since: now, previous: null };
  await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${STATE}, ${JSON.stringify(first)}::jsonb, now()) ON CONFLICT (key) DO NOTHING`);
  return (await readState()) ?? first;
}

/** The key for one try's stream address, or null when there is no master secret (the helper is then not used). */
export async function currentTryKey(attemptId: number, env: Record<string, string | undefined> = process.env): Promise<string | null> {
  const m = master(env);
  if (!m) return null;
  const st = await keyState();
  return tryKeyOf(keyOf(m, st.version), attemptId);
}

/** Is this the try's key (the current one, or the one before it within the grace time)? Asked by the helper. */
export async function verifyListenKey(attemptId: number, key: string | null, now = Date.now(), env: Record<string, string | undefined> = process.env): Promise<boolean> {
  const m = master(env);
  if (!m || !key || !/^[0-9a-f]{32}$/.test(key) || !(attemptId > 0)) return false;
  const st = await readState();
  if (!st) return false;
  const ok = (version: string) => timingSafeEqual(Buffer.from(tryKeyOf(keyOf(m, version), attemptId)), Buffer.from(key));
  if (ok(st.version)) return true;
  return olds(st, now).some((p) => ok(p.version));
}

/** Change the key now (the Owner's button, or the timer). The old key is still accepted for the grace time. */
export async function changeListenKey(by: { userId: number | null; name: string }, why: "button" | "timer", now = Date.now(), grace = OLD_KEY_GRACE_MS): Promise<{ ok: boolean; message: string }> {
  const st = await keyState(now);
  const next: State = { version: randomBytes(16).toString("hex"), since: now, previous: [{ version: st.version, until: now + grace }, ...olds(st, now)] };
  await db.execute(sql`UPDATE app_settings SET value = ${JSON.stringify(next)}::jsonb, updated_at = now() WHERE key = ${STATE}`);
  await db.execute(sql`INSERT INTO audit_log (user_id, action, entity_type, entity_id, after) VALUES (${by.userId}, 'settings.sola_listen_key_changed', 'setting', 'solaListenKey', ${JSON.stringify({ why, by: by.name, at: new Date(now).toISOString() })}::jsonb)`);
  const h = Math.round(grace / 3600_000);
  return { ok: true, message: `The helper key was changed. Calls already on the line keep working with the old key for ${h} hour${h === 1 ? "" : "s"}.` };
}

/** The timer: changes the key when it is solaListenKeyDays old (runs with the regular checks). */
export async function rotateListenKeyIfDue(s: Record<string, unknown>, now = Date.now()): Promise<boolean> {
  const st = await keyState(now);
  if (now - st.since < keyDays(s) * 86_400_000) return false;
  await changeListenKey({ userId: null, name: "automatic (every " + keyDays(s) + " days)" }, "timer", now, graceMs(s));
  return true;
}

/** For the Admin page: when the key was last changed and when it changes next. */
export async function keyInfo(s: Record<string, unknown>): Promise<{ since: Date; next: Date }> {
  const st = await keyState();
  return { since: new Date(st.since), next: new Date(st.since + keyDays(s) * 86_400_000) };
}
