import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { layoutIdFor, parseEditor, type Editor, type KeyDef, type Line } from "@/lib/ivr/menu-editor";
import { SCREENS } from "@/lib/ivr/screens";
import { unwrapValue } from "@/lib/settings";
import { LIVE_KEY, editScreenDraft } from "@/lib/screen-drafts";

/**
 * One screen's history (Abraham's new plan, Dec 2, 2026, section 3A item 6): every published change that touched this
 * screen (who, when, the reason, what changed), each with "Undo this change", which puts this screen's old lines and
 * keys back as a new draft. Other screens in the same draft are not touched. Nothing is deleted.
 */
export type ScreenPart = { layouts: Record<string, Line[]>; extra: Line[]; keys: KeyDef[] };

/** The layout ids that belong to a screen (its combined slots' menus, and its own id). */
function layoutIds(screen: string): string[] {
  return [...new Set([...(SCREENS[screen]?.combos ?? []).map(layoutIdFor), screen])];
}

export function screenPart(e: Editor, screen: string): ScreenPart {
  const layouts: Record<string, Line[]> = {};
  for (const id of layoutIds(screen)) if (e.layouts[id]) layouts[id] = e.layouts[id];
  return { layouts, extra: e.extra[screen] ?? [], keys: e.keys[screen] ?? [] };
}

/** The editor with this screen's lines and keys replaced by `part` (an absent layout goes back to as built). */
export function withScreenPart(e: Editor, screen: string, part: ScreenPart): Editor {
  const layouts = { ...e.layouts };
  for (const id of layoutIds(screen)) {
    if (part.layouts[id]) layouts[id] = part.layouts[id];
    else delete layouts[id];
  }
  const extra = { ...e.extra };
  if (part.extra.length) extra[screen] = part.extra;
  else delete extra[screen];
  const keys = { ...e.keys };
  if (part.keys.length) keys[screen] = part.keys;
  else delete keys[screen];
  // keep everything else in the draft (the Owner's own screens): only this screen's lines and keys change (audit, Dec 3)
  return { ...e, layouts, extra, keys };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What changed on this screen, in plain words. */
export function describeChange(before: ScreenPart, after: ScreenPart): string {
  const out: string[] = [];
  if (!same(before.layouts, after.layouts)) out.push("lines (order or on/off)");
  if (!same(before.extra, after.extra)) out.push("added lines");
  if (!same(before.keys, after.keys)) out.push("keys");
  return out.length ? `Changed: ${out.join(", ")}.` : "No change on this screen.";
}

export type HistoryRow = { id: number; at: Date | null; by: number | null; reason: string | null; what: string; current: boolean };

export async function screenHistory(screen: string, limit = 50): Promise<HistoryRow[]> {
  const rows = await db.select().from(schema.configVersions).where(eq(schema.configVersions.key, LIVE_KEY)).orderBy(desc(schema.configVersions.id)).limit(200);
  const out: HistoryRow[] = [];
  for (const r of rows) {
    const before = screenPart(parseEditor(unwrapValue(r.previous)), screen);
    const after = screenPart(parseEditor(unwrapValue(r.value)), screen);
    if (same(before, after)) continue;
    out.push({ id: r.id, at: r.publishedAt ?? r.createdAt ?? null, by: r.publishedBy ?? r.createdBy ?? null, reason: r.reason ?? null, what: describeChange(before, after), current: r.status === "live" });
    if (out.length >= limit) break;
  }
  return out;
}

/** Undo one published change on one screen: its lines and keys from before that change become a new draft. */
export async function undoScreenChange(screen: string, versionId: number, userId: number | null): Promise<{ error?: string }> {
  const isOwn = screen.startsWith("own:");
  if (!SCREENS[screen] && !isOwn) return { error: "Unknown screen." };
  const [row] = await db.select().from(schema.configVersions).where(and(eq(schema.configVersions.key, LIVE_KEY), eq(schema.configVersions.id, versionId))).limit(1);
  if (!row) return { error: "That change was not found in the history." };
  const old = screenPart(parseEditor(unwrapValue(row.previous)), screen);
  return editScreenDraft(screen, userId, "phone.screen_change_undone", (e) => withScreenPart(e, screen, old));
}
