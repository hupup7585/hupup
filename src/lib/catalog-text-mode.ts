/**
 * WB-36 (deep check website, Dec 2, 2026): how "Text me the catalog" on the website proves the number.
 *  - today (default): the ticked box, then the catalog texts, as now.
 *  - code: a 6-digit code is texted first (the sign-up code check: 10 minutes, 5 wrong tries, 3 codes a number an hour,
 *    10 an internet address an hour); the right code sends the catalog. It adds one text. Its box words are the sign-up
 *    code box's proposed words, so on the live site it runs only once those are approved (signupCodeActive); until then
 *    the live site keeps today's way.
 *  - email: "Text me the catalog" is turned off; "Email me the catalog" stays.
 *  - reply: we text one short line asking the person to reply CATALOG; the catalog goes only after that reply (within a
 *    day). Its words are the Owner's (siteCatalogReplyAskText, empty = not approved yet): with none, the preview uses a
 *    draft line and the live site keeps today's way.
 */
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

export const CATALOG_TEXT_MODES = ["today", "code", "email", "reply"] as const;
export type CatalogTextMode = (typeof CATALOG_TEXT_MODES)[number];
export const CATALOG_CODE_PAGE = "catalog-text"; // marks a code made for the catalog (not a texts sign-up)
export const CATALOG_REPLY_ASK_ACTION = "catalog.reply_ask";
/** Draft, preview only: never sent from the live site until the Owner saves approved words. */
export const CATALOG_REPLY_ASK_DRAFT = "Hup Up Attractions: To get our catalog by text, reply CATALOG.";
export const CATALOG_REPLY_ASKED_DRAFT = "We texted you. Reply CATALOG to that text to get our catalog.";

export function catalogTextModeFrom(s: Record<string, unknown>): CatalogTextMode {
  const v = String(s.siteCatalogTextMode ?? "today");
  return (CATALOG_TEXT_MODES as readonly string[]).includes(v) ? (v as CatalogTextMode) : "today";
}

/** The mode in force here: a mode whose words are not approved yet falls back to today's on the live site. */
export async function catalogTextMode(env: Record<string, string | undefined> = process.env): Promise<CatalogTextMode> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as Record<string, unknown>;
  const m = catalogTextModeFrom(s);
  const live = env.VERCEL_ENV === "production";
  if (m === "code" && !(await (await import("@/lib/signup-code-mode")).signupCodeOn(env))) return "today"; // WB-34: or turned on in Admin
  if (m === "reply" && live && !String(s.siteCatalogReplyAskText ?? "").trim()) return "today";
  return m;
}

export async function catalogReplyAskText(env: Record<string, string | undefined> = process.env): Promise<string | null> {
  const { getSettings } = await import("@/lib/settings");
  const own = String(((await getSettings()) as Record<string, unknown>).siteCatalogReplyAskText ?? "").trim();
  if (own) return own;
  return env.VERCEL_ENV === "production" ? null : CATALOG_REPLY_ASK_DRAFT;
}

/** Writes down that we asked this number to reply CATALOG. */
export async function recordCatalogReplyAsk(phone: string, ip: string | null) {
  await db.insert(schema.auditLog).values({ action: CATALOG_REPLY_ASK_ACTION, entityType: "phone", entityId: phone, ip, after: { answered: false } });
}

/** A CATALOG reply within a day of our ask (once): true when the catalog should go now. */
export async function takeCatalogReply(phone: string, now = new Date()): Promise<boolean> {
  const since = new Date(now.getTime() - 24 * 3600 * 1000);
  const [r] = await db
    .select()
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, CATALOG_REPLY_ASK_ACTION), eq(schema.auditLog.entityId, phone), gte(schema.auditLog.createdAt, since)))
    .orderBy(desc(schema.auditLog.id))
    .limit(1);
  if (!r || (r.after as { answered?: boolean } | null)?.answered) return false;
  const done = await db.update(schema.auditLog).set({ after: { answered: true, at: now.toISOString() } }).where(and(eq(schema.auditLog.id, r.id), sql`${schema.auditLog.after}->>'answered' = 'false'`)).returning({ id: schema.auditLog.id });
  return done.length > 0;
}

/** For the home page: today's way if the settings cannot be read. */
export async function catalogTextModeForPage(): Promise<CatalogTextMode> {
  try {
    return await catalogTextMode();
  } catch {
    return "today";
  }
}
