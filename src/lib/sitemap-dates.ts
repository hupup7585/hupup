/**
 * Deep check W-12 (Dec 2, 2026): the sitemap's "last changed" date for each page, from the newest Admin publish of the
 * words that page shows. A page with nothing published in Admin has no date (as today).
 */
export function pageKeys(path: string, wordKeys: readonly string[]): string[] {
  if (path === "") return [...wordKeys.filter((k) => !k.startsWith("siteTextUpdates") && !k.startsWith("sitePay") && !k.startsWith("sitePaid")), "siteHomeSections", "siteColors", "siteLogoUrl"];
  if (path === "/privacy") return ["legalPrivacyText", "legalPrivacyDate"];
  if (path === "/terms") return ["legalTermsText", "legalTermsDate"];
  if (path === "/sms-terms") return ["legalSmsTermsText", "legalSmsTermsDate"];
  if (path === "/text-alerts") return wordKeys.filter((k) => k.startsWith("siteTextUpdates") || k.startsWith("siteSignup"));
  if (path.startsWith("/p/")) return ["sitePages"];
  return [];
}

/** The newest publish time among the keys (null = never published in Admin). */
export async function lastPublished(keys: string[]): Promise<Date | null> {
  if (!keys.length) return null;
  try {
    const { db, schema } = await import("@/lib/db");
    const { and, inArray, isNotNull, desc } = await import("drizzle-orm");
    const [r] = await db
      .select({ at: schema.configVersions.publishedAt })
      .from(schema.configVersions)
      .where(and(inArray(schema.configVersions.key, keys), isNotNull(schema.configVersions.publishedAt)))
      .orderBy(desc(schema.configVersions.publishedAt))
      .limit(1);
    return r?.at ?? null;
  } catch {
    return null;
  }
}
