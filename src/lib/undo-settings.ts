import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, rawSetting, saveSetting, unwrapValue, type Settings } from "@/lib/settings";

/**
 * "Undo the last change" for one Admin page (rule R6, Abraham, Dec 2, 2026): the newest change to any of the page's
 * settings goes back to the value before it, together with the page's other settings changed by the same person in
 * the same save (within 10 seconds). Each step back is a new change (in the settings history and Activity), so it can
 * itself be undone. A setting changed again since (elsewhere) is left alone and named.
 */
export async function undoLastSettingsChange(keys: readonly (keyof Settings)[], userId: number | null, source: string): Promise<{ restored: string[]; skipped: string[] }> {
  const rows = await db
    .select()
    .from(schema.configVersions)
    .where(and(inArray(schema.configVersions.key, keys as string[]), eq(schema.configVersions.status, "live")))
    .orderBy(desc(schema.configVersions.id))
    .limit(50);
  const newest = rows[0];
  if (!newest) return { restored: [], skipped: [] };
  const at = newest.createdAt.getTime();
  const batch = rows.filter((r, i) => i === 0 || (r.createdBy === newest.createdBy && at - r.createdAt.getTime() <= 10_000));
  const seen = new Set<string>();
  const restored: string[] = [];
  const skipped: string[] = [];
  for (const r of batch) {
    if (seen.has(r.key)) continue;
    seen.add(r.key);
    const live = await rawSetting(r.key);
    const was = unwrapValue(r.value);
    const same = typeof live === "object" || typeof was === "object" ? JSON.stringify(live ?? null) === JSON.stringify(was ?? null) : String(live) === String(was);
    if (!same) {
      skipped.push(r.key);
      continue;
    }
    const prev = unwrapValue(r.previous);
    const back = prev == null ? (SETTING_DEFAULTS as Record<string, unknown>)[r.key] : prev;
    await saveSetting(r.key as keyof Settings, back as never, userId, `${source}: undo of version ${r.id}`.slice(0, 300));
    restored.push(r.key);
  }
  await db.insert(schema.auditLog).values({ userId, action: "settings.undo_last_change", entityType: "settings", entityId: source.slice(0, 100), after: { restored, skipped, newestVersion: newest.id } });
  return { restored, skipped };
}
