/**
 * WB-49 (deep check website, Dec 2, 2026): what the Terms switch controls. The Terms stay a draft until Abraham fills
 * the blanks (Nov 5 rule), so every switch is off by default.
 *  - website (today): termsLiveOn covers the website only (/terms, its links); Payments, New booking and the phone line
 *    keep today's rule (on only once the code's Terms have an effective date, and everywhere off the live site).
 *  - all: termsLiveOn covers all four.
 *  - separate: one switch each (termsLiveOn for the website, termsLivePayOn, termsLiveBookingOn, termsLivePhoneOn), with
 *    a Turn All On button in Admin > Website.
 * A channel turned on by a switch records the Owner's published Terms text (legal-pages.ts publishedTermsText), so the
 * acceptance keeps exactly what was shown; under today's rule it records the code's Terms as before.
 */
import { termsActive, CURRENT_TERMS_VERSION } from "@/lib/rental-terms";
import { TERMS_TEXT } from "@/lib/terms-content";

export const TERMS_SCOPES = ["website", "all", "separate"] as const;
export type TermsScope = (typeof TERMS_SCOPES)[number];
export type TermsChannel = "website" | "pay" | "booking" | "phone";
export const TERMS_CHANNEL_KEY: Record<TermsChannel, string> = { website: "termsLiveOn", pay: "termsLivePayOn", booking: "termsLiveBookingOn", phone: "termsLivePhoneOn" };

const on = (v: unknown) => v === true || v === "on" || v === "true";

export function termsScope(s: Record<string, unknown>): TermsScope {
  const v = String(s.termsSwitchScope ?? "website");
  return (TERMS_SCOPES as readonly string[]).includes(v) ? (v as TermsScope) : "website";
}

/** Is the channel's switch on (ignoring today's code rule)? */
export function termsSwitchOn(ch: TermsChannel, s: Record<string, unknown>): boolean {
  const scope = termsScope(s);
  if (ch === "website" || scope === "all") return on(s.termsLiveOn);
  if (scope === "separate") return on(s[TERMS_CHANNEL_KEY[ch]]);
  return false; // website scope: the other channels keep today's rule
}

/** The Terms step for this channel: today's rule, or the Owner's switch. */
export async function termsOnFor(ch: TermsChannel, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  if (termsActive(env)) return true;
  try {
    const { getSettings } = await import("@/lib/settings");
    return termsSwitchOn(ch, (await getSettings()) as Record<string, unknown>);
  } catch {
    return false;
  }
}

/** The Terms text and version an acceptance records now. */
export async function termsToRecord(env: Record<string, string | undefined> = process.env): Promise<{ text: string; version: string }> {
  if (termsActive(env)) return { text: TERMS_TEXT, version: CURRENT_TERMS_VERSION };
  const { publishedTermsText } = await import("@/lib/legal-pages");
  return publishedTermsText();
}
