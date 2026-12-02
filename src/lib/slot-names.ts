import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan 3F items 3 and 5 (Abraham, Dec 2, 2026): every recording slot's plain name can be renamed by the Owner,
 * not only slots added in Admin. The new name is what Admin shows (Recordings library, Hotline prompts > slots); the
 * slot's code name, its words and its recordings never change, and nothing on the phone line changes. Nothing is
 * renamed until the Owner renames it (an empty list); an empty name puts the built name back.
 */
const KEY = "recordingSlotNames";

export async function slotNameOverrides(): Promise<Record<string, string>> {
  try {
    const [row] = await db.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, KEY)).limit(1);
    const v = row?.value as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, n]) => typeof n === "string" && n.trim()).map(([k, n]) => [k, String(n)]));
  } catch {
    return {};
  }
}

export const nameOf = (key: string, built: string, names: Record<string, string>) => names[key] ?? built;

/** Sets (or, with an empty name, clears) one slot's plain name. Returns the name before, for the audit log and Undo. */
export async function setSlotName(key: string, name: string, userId: number | null): Promise<{ ok: boolean; message: string; before?: string | null }> {
  const n = String(name ?? "").replace(/\s+/g, " ").trim();
  if (n.length > 120) return { ok: false, message: "Type a name under 120 letters." };
  if (!/^[a-z0-9_:.-]+$/i.test(key)) return { ok: false, message: "Unknown slot." };
  const all = await slotNameOverrides();
  const before = all[key] ?? null;
  if (n) all[key] = n;
  else delete all[key];
  await db
    .insert(schema.appSettings)
    .values({ key: KEY, value: all, updatedBy: userId })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value: all, updatedAt: new Date(), updatedBy: userId } });
  return { ok: true, message: n ? "Saved" : "Saved: the built name is back", before };
}
