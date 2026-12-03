import { and, eq, gt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";

/*
 * Deep check Dec 2, 2026, items 26, 27, 28 and 31 (Phone line): health checks on System status, each OFF by default
 * (today: no check runs, nothing changes for callers).
 *  26  twilioFallbackCheck: is a "Primary handler fails" address set on the hotline number at Twilio? (read only)
 *  27  ttsHealthCheck: Google's voice makes one word with each background run (about every 3 hours) in business hours; the last result is shown.
 *      ttsFallbackVoice: the voice that says a name when Google is down ("none" = the hotline voice, today).
 *  28  slowStepAlertSeconds / ivrErrorLog / ivrLogKeepDays: slow phone steps and caught errors kept for Admin (the
 *      last 200), with one summary email a day when there are any.
 *  31  calls right now, and whether the database address is Neon's pooled one (read only).
 */

export type Tile = { state: "green" | "red" | "off" | "unknown"; title: string; detail: string };

type Fetcher = typeof fetch;

/** Item 26: the hotline number's fallback address at Twilio (read only). */
export async function twilioFallbackTile(deps: { fetcher?: Fetcher; env?: Record<string, string | undefined> } = {}): Promise<Tile> {
  const title = "Twilio Fallback When Our Server Is Down";
  const s = (await getSettings()) as Record<string, unknown>;
  if (s.twilioFallbackCheck !== true) return { state: "off", title, detail: "The check is off (Admin: Twilio fallback check)." };
  const env = deps.env ?? process.env;
  const sid = env.TWILIO_ACCOUNT_SID;
  const token = env.TWILIO_AUTH_TOKEN;
  const number = env.TWILIO_PHONE_NUMBER;
  if (!sid || !token || !number) return { state: "unknown", title, detail: "The Twilio account is not set in Vercel, so the number could not be read." };
  try {
    const url = `https://api.twilio.com/2010-04-01/Accounts/${sid}/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(number)}`;
    const r = await (deps.fetcher ?? fetch)(url, { headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}` }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) return { state: "unknown", title, detail: `Twilio answered ${r.status}; the number could not be read.` };
    const j = (await r.json()) as { incoming_phone_numbers?: { voice_fallback_url?: string | null }[] };
    const fb = j.incoming_phone_numbers?.[0]?.voice_fallback_url ?? "";
    return fb
      ? { state: "green", title, detail: "Set: if our server is down, Twilio plays the fallback and takes a message." }
      : { state: "red", title, detail: "Not set: if our server or the database is down, callers hear Twilio's \"application error\". Set \"Primary handler fails\" on the number in Twilio (free)." };
  } catch (e) {
    return { state: "unknown", title, detail: `Twilio could not be reached (${(e as Error).message}).` };
  }
}

/** Item 27: one word made by Google's voice with each background run (about every 3 hours), 9 AM to 11 PM. */
export async function runTtsHealthCheck(deps: { synth?: (text: string) => Promise<unknown>; now?: Date } = {}): Promise<"off" | "ok" | "failed" | "skipped"> {
  const s = (await getSettings()) as Record<string, unknown>;
  if (s.ttsHealthCheck !== true) return "off";
  const now = deps.now ?? new Date();
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }).format(now)) % 24;
  if (hour < 9 || hour >= 23) return "skipped";
  let ok = true;
  let why = "";
  try {
    const synth = deps.synth ?? (async (t: string) => (await import("@/lib/prompt-recordings")).synthesize(t, await (await import("@/lib/name-voice")).nameVoiceSetting()));
    if (!process.env.GOOGLE_TTS_API_KEY && !deps.synth) throw new Error("GOOGLE_TTS_API_KEY is not set");
    await synth("Hello");
  } catch (e) {
    ok = false;
    why = (e as Error).message;
  }
  await saveSetting("ttsHealthLast", JSON.stringify({ at: now.toISOString(), ok, why }));
  return ok ? "ok" : "failed";
}

export async function ttsHealthTile(): Promise<Tile> {
  const title = "Google Voice";
  const s = (await getSettings()) as Record<string, unknown>;
  if (s.ttsHealthCheck !== true) return { state: "off", title, detail: "The check is off (Admin: Google voice check)." };
  try {
    const last = JSON.parse(String(s.ttsHealthLast || "null")) as { at: string; ok: boolean; why?: string } | null;
    if (!last) return { state: "unknown", title, detail: "Not checked yet (it runs with the background jobs, about every 3 hours, 9 AM to 11 PM)." };
    const when = new Date(last.at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
    return last.ok ? { state: "green", title, detail: `Working (checked ${when}).` } : { state: "red", title, detail: `Not working at ${when}: ${last.why || "no answer"}. Names are said in the fallback voice.` };
  } catch {
    return { state: "unknown", title, detail: "The last result could not be read." };
  }
}

/** Item 27: the voice for a name when Google failed: "none" = the hotline voice (today), else a Twilio voice. */
export function ttsFallbackVoice(s: Record<string, unknown>): string | null {
  const v = String(s.ttsFallbackVoice ?? "none").trim();
  return /^(Polly|Google)\.[A-Za-z0-9-]+$/.test(v) ? v : null;
}

/* ---- Item 28: slow steps and caught errors, kept for Admin ---- */

export type ProblemRow = { at: string; callSid: string; action: string; ms: number; error?: string };
const LOG_KEY = "ivrProblemLog";
const MAX_ROWS = 200;

/** Called after each phone step: keeps it when it was slow (Admin seconds; 0 = off) or ended in a caught error. */
export async function noteStep(row: Omit<ProblemRow, "at">, now = new Date()): Promise<boolean> {
  try {
    const s = (await getSettings()) as Record<string, unknown>;
    const slow = Number(s.slowStepAlertSeconds ?? 0);
    const isSlow = Number.isFinite(slow) && slow > 0 && row.ms >= slow * 1000;
    const isError = Boolean(row.error) && s.ivrErrorLog === true;
    if (!isSlow && !isError) return false;
    const keep = Number(s.ivrLogKeepDays ?? 30);
    const cutoff = now.getTime() - (Number.isFinite(keep) && keep >= 1 ? keep : 30) * 86_400_000;
    const list = readLog(s).filter((r) => new Date(r.at).getTime() >= cutoff);
    list.push({ at: now.toISOString(), ...row, ...(row.error ? { error: String(row.error).slice(0, 300) } : {}) });
    await saveSetting(LOG_KEY, JSON.stringify(list.slice(-MAX_ROWS)));
    return true;
  } catch {
    return false;
  }
}

export function readLog(s: Record<string, unknown>): ProblemRow[] {
  try {
    const raw = s[LOG_KEY];
    const v = (typeof raw === "string" ? JSON.parse(raw || "[]") : raw) as ProblemRow[];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** The daily summary email (only when something was kept in the last day). */
export async function emailProblemSummary(now = new Date()): Promise<number> {
  const s = (await getSettings()) as Record<string, unknown>;
  const day = readLog(s).filter((r) => now.getTime() - new Date(r.at).getTime() < 86_400_000);
  if (!day.length) return 0;
  const errors = day.filter((r) => r.error).length;
  const lines = day.slice(-20).map((r) => `${new Date(r.at).toLocaleString("en-US", { timeZone: "America/New_York" })}: ${r.action}, ${(r.ms / 1000).toFixed(1)} seconds${r.error ? `, error: ${r.error}` : ""}`);
  await (await import("@/lib/ops-alerts")).alertOwner("Phone problems in the last day", `${day.length} slow or failed phone steps in the last day (${errors} with an error). The newest:\n${lines.join("\n")}\nThe full list is on System status, Phone line health.`).catch(() => undefined);
  return day.length;
}

/* ---- Item 31: load ---- */

export async function callsNowTile(now = new Date()): Promise<Tile> {
  const title = "Calls Right Now";
  try {
    const since = new Date(now.getTime() - 15 * 60_000);
    const [r] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.callSessions)
      .where(and(eq(schema.callSessions.status, "in_progress"), gt(schema.callSessions.startedAt, since)));
    const n = Number(r?.n ?? 0);
    return { state: "green", title, detail: `${n} call${n === 1 ? "" : "s"} on the line (started in the last 15 minutes and not ended).` };
  } catch (e) {
    return { state: "unknown", title, detail: `Could not be counted (${(e as Error).message}).` };
  }
}

export function poolerTile(env: Record<string, string | undefined> = process.env): Tile {
  const title = "Database Connection for Busy Days";
  try {
    const host = new URL(String(env.DATABASE_URL ?? "")).hostname;
    if (!host) return { state: "unknown", title, detail: "DATABASE_URL is not set." };
    return host.includes("-pooler")
      ? { state: "green", title, detail: "Uses Neon's pooled connection, so many calls at once share connections." }
      : { state: "red", title, detail: "Not the pooled connection: on a busy day many calls at once can run out of database connections. In Vercel, use Neon's address with \"-pooler\" in it (free)." };
  } catch {
    return { state: "unknown", title, detail: "DATABASE_URL could not be read." };
  }
}

/** PH-05 (d): laser tag items whose name gives no gun count (shown only with laserOfferMode "warn"). */
export async function laserNamesTile(): Promise<Tile | null> {
  const s = (await getSettings()) as Record<string, unknown>;
  if (s.laserOfferMode !== "warn") return null;
  const title = "Laser Items With No Gun Count in the Name";
  try {
    const rows = await db
      .select({ id: schema.products.id, name: schema.products.name, cat: schema.categories.name })
      .from(schema.products)
      .innerJoin(schema.categories, eq(schema.products.categoryId, schema.categories.id))
      .where(eq(schema.products.active, true));
    const bad = rows.filter((r) => /laser/i.test(r.cat) && !/\b[64]\b/.test(r.name) && !/pack/i.test(r.name));
    return bad.length
      ? { state: "red", title, detail: `${bad.map((b) => `${b.name} (item ${b.id})`).join(", ")}: callers hear "To add another, press 1." after these. Add the gun count to the name in Catalog, or choose the offer per item.` }
      : { state: "green", title, detail: "Every laser tag item names its gun count." };
  } catch (e) {
    return { state: "unknown", title, detail: `Could not be read (${(e as Error).message}).` };
  }
}

export async function phoneHealthTiles(): Promise<Tile[]> {
  const tiles = await Promise.all([twilioFallbackTile(), ttsHealthTile(), callsNowTile(), Promise.resolve(poolerTile()), laserNamesTile()]);
  return tiles.filter((t): t is Tile => t !== null);
}
