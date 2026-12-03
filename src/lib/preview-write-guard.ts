/**
 * New plan WF-4 (Website-First p2 rule 4, p11 test 15; Complete Rental System p4, p18 §19, test 21): the preview site
 * (VERCEL_ENV "preview") shares the live database. Whether it gets its own database is Abraham's decision, so this
 * guard is OFF by default and nothing changes until the Vercel variable PREVIEW_WRITE_GUARD is set to exactly "on".
 *
 * While it is "on" and VERCEL_ENV is "preview":
 *  - texts (sendMessage), emails (sendEmail) and outgoing calls (staff ring legs, the Sola PhonePay leg) are refused
 *    before any database row or network call, and only a console line is written;
 *  - new bookings and order changes (reserveItem, createOrderWithItems, editOrderItems, the pay page's link options,
 *    Send payment link) are refused. Customers see only the existing "could not book / not saved" outcomes; staff see
 *    PREVIEW_WRITE_MESSAGE.
 *
 * The live site (VERCEL_ENV "production") and development builds are never affected, whatever the variable says.
 * Any value other than "on" (unset, "1", "true", "ON ") means off, exactly as before.
 */
export const PREVIEW_WRITE_GUARD_VAR = "PREVIEW_WRITE_GUARD";

/** Staff-facing (Admin) only; never shown to customers. */
export const PREVIEW_WRITE_MESSAGE = "Not done: this is the preview site, and PREVIEW_WRITE_GUARD is on, so orders are not saved and texts, emails and calls are not sent here. Use the live site.";

/** The send result sendMessage and sendEmail return while the guard is on (staff only see it in logs). */
export const PREVIEW_SEND_REFUSED = "Not sent: preview site (PREVIEW_WRITE_GUARD is on).";

type Env = Record<string, string | undefined>;
// read by name (not process.env[...]) so the handover environment-variable list names it
const liveEnv = (): Env => ({ VERCEL_ENV: process.env.VERCEL_ENV, PREVIEW_WRITE_GUARD: process.env.PREVIEW_WRITE_GUARD });

export function previewWriteGuardOn(env: Env = liveEnv()): boolean {
  return env.VERCEL_ENV === "preview" && env[PREVIEW_WRITE_GUARD_VAR] === "on";
}

/** True (and one console line with the real reason) when this write or send must be refused. */
export function previewRefuses(what: string, env: Env = liveEnv()): boolean {
  if (!previewWriteGuardOn(env)) return false;
  console.warn(`[preview-write-guard] refused on the preview site: ${what} (PREVIEW_WRITE_GUARD is on)`);
  return true;
}
