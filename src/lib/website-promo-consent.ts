import { webConsentCopy } from "@/lib/sms-terms-v2";

/**
 * Deep check W-01 / WB-33 (Dec 2, 2026): the website promotions box (Text Updates page and the home page's Stay
 * Informed) signs a person up right away (decision 17, no YES reply), but today's words next to the box still describe
 * the YES reply. The Owner writes the new words in Admin ("webConsentMarketingWeb", customer words: "I approve these
 * exact words") and turns on "webConsentMarketingWebOn". Until both are done the box keeps today's words (default).
 * Each sign-up records the exact words and their version, so old sign-ups keep the words they saw.
 *
 * Only the website sign-up uses this; the pay page and New booking keep their own words (their box still uses the YES
 * reply, so today's words are right there), and so does the staff read-aloud line (staff sign-ups keep the YES step).
 */
export const PROMO_MUST_KEEP: readonly { re: RegExp; words: string }[] = [
  { re: /\bSTOP\b/, words: "STOP" },
  { re: /\bHELP\b/, words: "HELP" },
  { re: /data rates/i, words: "message and data rates" },
  { re: /not a condition of purchase/i, words: "consent is not a condition of purchase" },
];

export function checkWebPromoConsent(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  if (t.length > 600) return "Keep the box words to 600 characters or fewer.";
  if (/[<>]/.test(t)) return "Plain words only: no < or > signs.";
  if (/\breply\s+YES\b/i.test(t)) return "The website box signs people up right away, with no YES reply: please leave out the YES reply.";
  const missing = PROMO_MUST_KEEP.filter((m) => !m.re.test(t)).map((m) => m.words);
  if (missing.length) return `The texting approval needs the box to say: ${missing.join(", ")}.`;
  return null;
}

/** The words and version for the website promotions box now. */
export async function websitePromoConsent(env: Record<string, string | undefined> = process.env): Promise<{ marketing: string; version: string; isNew: boolean }> {
  const base = webConsentCopy(env);
  try {
    const { getSettings } = await import("@/lib/settings");
    const s = (await getSettings()) as Record<string, unknown>;
    const on = s.webConsentMarketingWebOn === true || s.webConsentMarketingWebOn === "on" || s.webConsentMarketingWebOn === "true";
    const v = typeof s.webConsentMarketingWeb === "string" ? s.webConsentMarketingWeb.trim() : "";
    if (on && v && checkWebPromoConsent(v) === null) {
      const { createHash } = await import("node:crypto");
      return { marketing: v, version: `${base.version}-web-${createHash("sha256").update(v).digest("hex").slice(0, 8)}`, isNew: true };
    }
  } catch {
    /* today's words */
  }
  return { marketing: base.marketing, version: base.version, isNew: false };
}
