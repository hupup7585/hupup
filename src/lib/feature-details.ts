import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { FeatureSwitch } from "@/lib/feature-switches";

/*
 * O54 (Phase 1): more about each feature on the Feature Switches list, shown only while featureDetailsOn is on (off by
 * default): Beta (a preview or test-only state), what it depends on (another switch that must be on first), when it was
 * last switched and by whom (the settings history; nothing new is stored), and Roll Back (the setting's history, where
 * "Use This Version" puts an earlier value back as a draft). Cost and a usage meter are open questions for Abraham.
 */
export type FeatureDetail = { beta: boolean; dependsOn: string[]; changedAt: Date | null; changedBy: string | null; rollBack: boolean };

/** Another switch a feature needs on first (by feature id). Only links that are certain in the code. */
export const FEATURE_DEPENDS: Record<string, string[]> = {};

export const isBeta = (state: string) => /preview|test/i.test(state);

export async function featureDetails(list: FeatureSwitch[]): Promise<Record<string, FeatureDetail>> {
  const keys = [...new Set(list.map((f) => f.settingKey).filter((k): k is string => !!k))];
  const rows = keys.length
    ? await db
        .select({ key: schema.configVersions.key, at: schema.configVersions.publishedAt, by: schema.adminUsers.name })
        .from(schema.configVersions)
        .leftJoin(schema.adminUsers, eq(schema.adminUsers.id, schema.configVersions.publishedBy))
        .where(and(inArray(schema.configVersions.key, keys), inArray(schema.configVersions.status, ["live", "replaced"])))
        .orderBy(desc(schema.configVersions.id))
    : [];
  const last = new Map<string, { at: Date | null; by: string | null }>();
  for (const r of rows) if (!last.has(r.key)) last.set(r.key, { at: r.at, by: r.by });
  const label = new Map(list.map((f) => [f.id, f.label]));
  const out: Record<string, FeatureDetail> = {};
  for (const f of list) {
    const l = f.settingKey ? last.get(f.settingKey) : undefined;
    out[f.id] = {
      beta: isBeta(f.state),
      dependsOn: (FEATURE_DEPENDS[f.id] ?? []).map((id) => label.get(id) ?? id),
      changedAt: l?.at ?? null,
      changedBy: l?.by ?? (l ? "System" : null),
      rollBack: !!l,
    };
  }
  return out;
}
