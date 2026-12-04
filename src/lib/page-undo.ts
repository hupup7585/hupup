import { and, desc, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, unwrapValue } from "@/lib/settings";

/**
 * "Undo the last change" for a whole Admin page (new plan rule R6, Abraham, Dec 2, 2026): every save on the page is
 * tagged with one reason (pageSaveTag), so one save that changed several settings is undone together. Pressing again
 * steps back one more save (an undo is never itself undone by the next press). Owner checks are the caller's.
 */
export const pageSaveTag = (page: string) => `${page} (save ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)})`;
const UNDO = "Undo: ";

export class UndoError extends Error {}

/** The save the next undo would reverse, or null when there is nothing to undo. */
async function lastSave(keys: string[]) {
  const rows = await db
    .select()
    .from(schema.configVersions)
    .where(and(inArray(schema.configVersions.key, keys), inArray(schema.configVersions.status, ["live", "replaced"])))
    .orderBy(desc(schema.configVersions.id));
  const undone = new Set<string>();
  for (const r of rows) {
    const reason = r.reason ?? "";
    if (reason.startsWith(UNDO)) {
      undone.add(reason.slice(UNDO.length));
      continue;
    }
    if (undone.has(reason)) continue;
    // every setting this one save changed (the newest row per setting)
    // (a change saved before pages were tagged is undone on its own)
    const seen = new Set<string>();
    const group = /\(save [a-z0-9]+\)$/.test(reason) ? rows.filter((x) => x.reason === reason && !seen.has(x.key) && seen.add(x.key)) : [r];
    return { reason, group };
  }
  return null;
}

/** Undo the page's last save. Returns the settings put back, or throws UndoError with a plain reason. */
export async function undoLastPageChange(keys: string[], userId: number | null): Promise<string[]> {
  const last = await lastSave(keys);
  if (!last) throw new UndoError("Nothing has been changed on this page yet.");
  const current = new Map((await db.select().from(schema.appSettings).where(inArray(schema.appSettings.key, last.group.map((g) => g.key)))).map((r) => [r.key, r.value]));
  // Admin deep audit (Dec 4, 2026): a list setting (Discounts, Offers) is kept as the list but its history as the list's
  // text, so text that reads as JSON is compared by what it holds (before, Undo always said it had changed)
  const asJson = (v: unknown) => {
    if (typeof v !== "string") return JSON.stringify(v ?? null);
    try {
      return JSON.stringify(JSON.parse(v));
    } catch {
      return JSON.stringify(v);
    }
  };
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null) || String(a) === String(b) || asJson(a) === asJson(b);
  for (const g of last.group) if (!same(current.get(g.key), unwrapValue(g.value))) throw new UndoError("A setting on this page changed since that save (on another page or by the system). Nothing changed.");
  for (const g of last.group) await saveSetting(g.key as never, unwrapValue(g.previous) as never, userId, `${UNDO}${last.reason}`);
  return last.group.map((g) => g.key);
}

/** Whether the page has a save to undo (to show or grey out the button). */
export async function canUndoPage(keys: string[]): Promise<boolean> {
  return Boolean(await lastSave(keys));
}

