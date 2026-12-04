import { db, schema } from "@/lib/db";
import { normTag, parseTargets } from "@/lib/campaign-extras-parse";

export * from "@/lib/campaign-extras-parse";

/**
 * Admin idea #8 (Dec 4, 2026): bulk text extras, every switch Off (today: one list, everyone signed up for promos).
 * - campaignTemplatesOn: "Use a Template" on Write a Campaign fills the offer from campaignTemplates.
 * - campaignTargetingOn: a campaign can be sent only to customers with chosen tags (Customer tags). Targeting only
 *   narrows the list: consent, STOP, the yearly limit, quiet hours and Shabbos holds all still apply.
 * Cost (unchanged, Twilio): about $0.0083 per SMS segment, $0.0220 per picture text, plus carrier fees.
 */
type St = Record<string, unknown>;
export const templatesOn = (st: St) => st.campaignTemplatesOn === true;
export const targetingOn = (st: St) => st.campaignTargetingOn === true;
export const targetOf = (st: St, id: number) => (targetingOn(st) ? parseTargets(st.campaignTargets)[String(id)] ?? [] : []);

/** Customer IDs that have any of these tags. */
export async function customersWithTags(tags: string[]): Promise<Set<number>> {
  const want = new Set(tags.map(normTag).filter(Boolean));
  if (!want.size) return new Set();
  const rows = await db.select({ id: schema.customerProfiles.customerId, tags: schema.customerProfiles.tags }).from(schema.customerProfiles);
  return new Set(rows.filter((r) => (r.tags ?? []).some((t) => want.has(normTag(String(t))))).map((r) => r.id));
}

/** The list narrowed to the campaign's tags (unchanged with targeting Off or no tags chosen). */
export async function narrowToTarget<T extends { customerId: number }>(st: St, campaignId: number, list: T[]): Promise<T[]> {
  const tags = targetOf(st, campaignId);
  if (!tags.length) return list;
  const ok = await customersWithTags(tags);
  return list.filter((x) => ok.has(x.customerId));
}

/** Save a campaign's tags (Owner). Empty = everyone signed up, as today. */
export async function saveTarget(st: St, campaignId: number, tags: string[], userId: number | null) {
  const all = parseTargets(st.campaignTargets);
  if (tags.length) all[String(campaignId)] = tags;
  else delete all[String(campaignId)];
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("campaignTargets" as never, JSON.stringify(all) as never, userId, "Saved on the Campaigns page");
  await db.insert(schema.auditLog).values({ userId, action: "campaign.target", entityType: "campaign", entityId: String(campaignId), after: { tags } });
}
