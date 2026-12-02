import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { Exec } from "@/lib/sms-consent";

/*
 * JOIN by text (Abraham, Nov 27, 2026, 1:52 AM; widened Nov 29, 2026, 12:13 AM): a text of JOIN (any case, any spaces)
 * from any number signs it up for seasonal offers right away, with no "reply YES" step, and a consent record (keyword,
 * number, Eastern time). A STOP wins until the next START or JOIN; never twice. The promo limit (5 a year) and the
 * Shabbes / Yom Tov holds apply as for every promotion. START asks YES instead (sms-inbound).
 */
export const CATALOG_JOIN_SOURCE = "catalog text JOIN reply";
/** The invite line in the catalog text, word for word (Abraham's wording); saved with every record. */
export const CATALOG_JOIN_INVITE = "To join our seasonal offers, reply JOIN. You will never miss a deal, special, or new rentals, up to 5 messages a year.";
export const CATALOG_JOIN_VERSION = "catalog-join-2026-11-27";

/** The confirmation reply: Abraham approved the seasonal offers sign-up text on Nov 27, 2026 (src/lib/seasonal-confirm.ts). */
export const CATALOG_JOIN_CONFIRM_ON = true;

/** Did this number get the catalog by text? (key 8, the website, or a CATALOG reply all log "catalog_reply") */
export async function gotCatalogText(exec: Exec, phone: string): Promise<boolean> {
  const [m] = await exec
    .select({ id: schema.messages.id })
    .from(schema.messages)
    // Deep check Nov 29 S29: only a catalog text that went out counts (one held, blocked, canceled or failed was never seen)
    .where(and(eq(schema.messages.toNumber, phone), eq(schema.messages.event, "catalog_reply"), notInArray(schema.messages.status, ["held", "blocked", "canceled", "failed", "undelivered"])))
    .limit(1);
  return Boolean(m);
}

/** What the consent record says the customer did (internal record, never sent). */
export const JOIN_KEYWORD_WORDING = "The customer texted the keyword JOIN to (845) 415-7585. JOIN signs the number up for seasonal promotional texts right away, up to 5 a year (Abraham, Nov 29, 2026).";
export const JOIN_KEYWORD_VERSION = "join-keyword-2026-11-29";

/**
 * JOIN (Abraham, Nov 29, 2026, 12:13 AM): a text of JOIN from any number signs it up for promotional texts right away,
 * with no "reply YES" step, and the approved sign-up confirmation goes out. A STOP on any record with the number is
 * lifted for promotions (the customer asked for them again); order and service texts stay off until START and YES,
 * because their last consent record is still the STOP. Already signed up: nothing new. Runs inside the caller's locked
 * transaction. The consent record keeps the keyword, the number and the time (Eastern).
 */
export async function catalogJoin(tx: Exec, c: { id: number; smsOptOut: boolean; marketingOptIn: boolean }, phone: string, text: string, now = new Date()): Promise<{ result: "joined" | "already"; sendConfirmation: boolean }> {
  if (c.marketingOptIn && !c.smsOptOut) return { result: "already", sendConfirmation: false };
  if (c.smsOptOut) await tx.update(schema.customers).set({ smsOptOut: false }).where(eq(schema.customers.phone, phone)); // every record (J1)
  const at = now.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
  const { recordConsentDetailed } = await import("@/lib/sms-consent");
  await recordConsentDetailed(
    { phone, scope: "marketing", action: "opt_in", source: "keyword", method: "keyword", keyword: "JOIN", wording: JOIN_KEYWORD_WORDING, wordingVersion: JOIN_KEYWORD_VERSION, response: `texted "${text.trim().slice(0, 120)}" on ${at} ET`, viaJoinKeyword: true },
    tx,
  );
  // every record with the number counts as signed up (as STOP and NOPROMO count for every record)
  await tx.update(schema.customers).set({ marketingOptIn: true, marketingOptInAt: now }).where(eq(schema.customers.phone, phone));
  return { result: "joined", sendConfirmation: CATALOG_JOIN_CONFIRM_ON };
}

/**
 * Other bug 2 (Hark for Abraham, Dec 1, 2026; deep check Nov 29 V3): Twilio blocks every text to a number after STOP
 * until it texts START, or a keyword added under Opt-in keywords in the Twilio Console (Messaging > Services > the
 * Hup Up Attractions service > Opt-Out Management). JOIN has not been added there yet. So a JOIN after a STOP is
 * saved here (promotions on), and Twilio then refuses the confirmation with error 21610. True when the newest consent
 * record of the number is that JOIN and a STOP came before it: the 21610 is Twilio's old STOP, not a new one, and the
 * JOIN sign-up must not be undone.
 */
export async function joinAfterStopBlockedByTwilio(phone: string, exec: Pick<typeof db, "select"> = db): Promise<boolean> {
  const rows = await exec
    .select({ action: schema.smsConsents.action, keyword: schema.smsConsents.keyword })
    .from(schema.smsConsents)
    // Audit (Dec 1, 2026): only the two programs count; a later one-time catalog consent (scope "catalog") is not a STOP
    // or a sign-up, and must not hide the JOIN
    .where(and(eq(schema.smsConsents.phone, phone), inArray(schema.smsConsents.scope, ["transactional", "marketing"])))
    .orderBy(desc(schema.smsConsents.createdAt), desc(schema.smsConsents.id));
  const [newest] = rows;
  if (!newest || newest.action !== "opt_in" || (newest.keyword ?? "").toUpperCase() !== "JOIN") return false;
  return rows.some((r) => r.action === "opt_out");
}
