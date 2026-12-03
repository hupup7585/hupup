import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

type Exec = { execute: typeof db.execute };

/**
 * Books deep check B-19 (Dec 3, 2026): an "only once" claim (a button pressed twice, one automatic reply per sender),
 * kept out of the activity log, which is append-only. Call inside a transaction that holds a lock on the key. Returns
 * the claim's id, or null when an unexpired claim with this key is already there. Expired claims are cleaned here.
 */
export async function claimKey(tx: Exec, key: string, seconds: number, now = new Date()): Promise<number | null> {
  await tx.execute(sql`DELETE FROM action_claims WHERE expires_at < ${new Date(now.getTime() - 86_400_000)}`);
  const hit = await tx.execute(sql`SELECT 1 FROM action_claims WHERE key = ${key} AND expires_at > ${now} LIMIT 1`);
  if (hit.rows.length) return null;
  const r = await tx.execute(sql`INSERT INTO action_claims (key, created_at, expires_at) VALUES (${key}, ${now}, ${new Date(now.getTime() + seconds * 1000)}) RETURNING id`);
  return Number((r.rows[0] as { id: number }).id);
}

/** Let a claim go (the action failed, so a retry is not a double press). */
export async function releaseClaim(id: number) {
  await db.execute(sql`DELETE FROM action_claims WHERE id = ${id}`);
}
