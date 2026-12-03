/**
 * O-15 / O-16 (deep check, Dec 2, 2026): backups kept in storage (R2), the last N weeks. An index file
 * (backups/index.json) lists what is there; older ones are removed when a new one is saved (only backup files, which
 * the Owner chose to keep for N weeks; no customer record is touched). Settings (All Settings > Backups):
 * backupKeepWeeks (blank = email only, as today), backupFilesOn (off), backupLockOn (off; password = BACKUP_PASSWORD).
 */
export type StoredBackup = { name: string; key: string; kind: "data" | "files"; at: string; bytes: number };
const INDEX_KEY = "backups/index.json";
export const FILES_KEEP_WEEKS_DEFAULT = 4;

export function keepWeeksOf(v: unknown): number | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isInteger(n) && n >= 1 && n <= 52 ? n : null;
}
export const checkKeepWeeks = (v: string) => (!v.trim() || keepWeeksOf(v) !== null ? null : "Write a whole number of weeks from 1 to 52, or leave it blank (email only).");
export const validStoredName = (n: string) => /^hupup-(backup|files)-\d{4}-\d{2}-\d{2}\.json\.gz(\.locked)?$/.test(n);

export async function storedBackups(): Promise<StoredBackup[]> {
  const { r2Get } = await import("@/lib/r2");
  const r = await r2Get(INDEX_KEY).catch(() => null);
  if (!r?.ok) return [];
  try {
    const list = (await r.json()) as StoredBackup[];
    return Array.isArray(list) ? list.filter((x) => x && validStoredName(String(x.name))) : [];
  } catch {
    return [];
  }
}

/** Save one backup and drop the ones of its kind beyond the last `keepWeeks`. */
export async function storeBackup(name: string, kind: StoredBackup["kind"], data: Uint8Array, keepWeeks: number, now = new Date()): Promise<{ removed: string[] }> {
  if (!validStoredName(name)) throw new Error("Not a backup name.");
  const r2 = await import("@/lib/r2");
  if (!r2.r2Ready()) throw new Error("Storage (R2) is not set up, so the backup could not be kept there.");
  if ((await r2.r2Used().catch(() => 0)) + data.byteLength > r2.R2_STOP_BYTES) throw new Error("Storage is nearly full (9 GB), so the backup was not kept there.");
  const key = `backups/${name}`;
  await r2.r2Put(key, data, "application/octet-stream");
  const list = (await storedBackups()).filter((x) => x.name !== name);
  list.push({ name, key, kind, at: now.toISOString(), bytes: data.byteLength });
  list.sort((a, b) => b.at.localeCompare(a.at));
  const keep: StoredBackup[] = [];
  const removed: string[] = [];
  const seen: Record<string, number> = {};
  for (const b of list) {
    seen[b.kind] = (seen[b.kind] ?? 0) + 1;
    if (seen[b.kind] <= keepWeeks) keep.push(b);
    else {
      await r2.r2Delete(b.key).catch(() => undefined);
      removed.push(b.name);
    }
  }
  await r2.r2Put(INDEX_KEY, Buffer.from(JSON.stringify(keep)), "application/json");
  return { removed };
}

export type BackupOptions = { keepWeeks: number | null; filesOn: boolean; lockOn: boolean };
export async function backupOptions(): Promise<BackupOptions> {
  const { getSettings } = await import("@/lib/settings");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  return { keepWeeks: keepWeeksOf(st.backupKeepWeeks), filesOn: st.backupFilesOn === true, lockOn: st.backupLockOn === true };
}
