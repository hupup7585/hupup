import { decryptValue, encryptValue } from "@/lib/api-keys";
import { getSettings, saveSetting } from "@/lib/settings";
import { newTotpKey, otpauthUri, totpMatch } from "@/lib/totp";

/**
 * Decided item A35 (Abraham, Nov 3-8, 2026): the Owner and the Secretary sign in by password or a code by text or
 * email; Delivery by code only (the default). Listed alternatives: passkeys and an authenticator app. Built here: the
 * authenticator app (authAppOn, All Settings, System, Off). The Owner or the Secretary sets it up under My Account
 * (the app's key is shown once, then kept encrypted), then may sign in with the app's 6-digit code instead of a sent
 * code. Delivery never (code by text only, as decided). Passkeys are not built: they need an outside library.
 *
 * Stored in authAppSecrets: {"<user id>": {"key": encrypted, "lastStep": n}}; "pending" holds a key being set up until
 * its first code is confirmed.
 */
type Entry = { key: string; lastStep: number; pending?: boolean };
type St = Record<string, unknown> | null | undefined;
export const authAppOn = (st: St) => st?.authAppOn === true;
export const authAppRole = (role: string) => role === "owner" || role === "secretary";

function all(st: St): Record<string, Entry> {
  try {
    const v = JSON.parse(String(st?.authAppSecrets ?? "") || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, Entry>) : {};
  } catch {
    return {};
  }
}
async function write(map: Record<string, Entry>, userId: number | null) {
  await saveSetting("authAppSecrets" as never, JSON.stringify(map) as never, userId, "My Account, authenticator app");
}

/** Set up (or not) for this person: "on", "pending" (key shown, first code not confirmed yet) or "off". */
export async function authAppState(userId: number): Promise<"on" | "pending" | "off"> {
  const e = all((await getSettings()) as unknown as St)[String(userId)];
  return !e ? "off" : e.pending ? "pending" : "on";
}

/** A new key for this person, waiting for its first code. Returns the key and the app link (shown once). */
export async function startAuthApp(userId: number, account: string): Promise<{ key: string; uri: string }> {
  const key = newTotpKey();
  const map = all((await getSettings()) as unknown as St);
  map[String(userId)] = { key: encryptValue(key), lastStep: -1, pending: true };
  await write(map, userId);
  return { key, uri: otpauthUri(key, account) };
}

/** While setting up: the key (and app link) to type into the app, for this person only. */
export async function pendingKeyFor(userId: number, account: string): Promise<{ key: string; uri: string } | null> {
  const e = all((await getSettings()) as unknown as St)[String(userId)];
  if (!e?.pending) return null;
  try {
    const key = decryptValue(e.key);
    return { key, uri: otpauthUri(key, account) };
  } catch {
    return null;
  }
}

/** Confirms the setup with the first code from the app. */
export async function confirmAuthApp(userId: number, code: string, now = Date.now()): Promise<boolean> {
  const map = all((await getSettings()) as unknown as St);
  const e = map[String(userId)];
  if (!e?.pending) return false;
  const step = totpMatch(decryptValue(e.key), code, now, e.lastStep);
  if (step === null) return false;
  map[String(userId)] = { key: e.key, lastStep: step };
  await write(map, userId);
  return true;
}

export async function removeAuthApp(userId: number, byUserId: number | null) {
  const map = all((await getSettings()) as unknown as St);
  delete map[String(userId)];
  await write(map, byUserId);
}

/** Checks a sign-in code; a right code is used up (the same code never works twice). */
export async function checkAuthAppCode(userId: number, code: string, now = Date.now()): Promise<boolean> {
  const map = all((await getSettings()) as unknown as St);
  const e = map[String(userId)];
  if (!e || e.pending) return false;
  let key: string;
  try {
    key = decryptValue(e.key);
  } catch {
    return false;
  }
  const step = totpMatch(key, code, now, e.lastStep);
  if (step === null) return false;
  map[String(userId)] = { ...e, lastStep: step };
  await write(map, userId);
  return true;
}
