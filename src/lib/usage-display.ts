import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * O22 (Phase 1; Website-First p9 "usage and size"): how full the free database is and which tables are largest,
 * for System Status (setting "usageDisplayOn", off = today). Read only.
 */
export const DB_PLAN_BYTES = 1024 * 1024 * 1024; // Neon free plan, as written in inbox.ts

export type TableSize = { table: string; bytes: number; rows: number };

export async function largestTables(limit = 10): Promise<TableSize[]> {
  const r = await db.execute(sql`
    SELECT c.relname AS t, pg_total_relation_size(c.oid)::bigint AS b, GREATEST(c.reltuples, 0)::bigint AS n
    FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
    WHERE c.relkind = 'r' AND ns.nspname = 'public'
    ORDER BY pg_total_relation_size(c.oid) DESC LIMIT ${limit}`);
  return (r.rows as { t: string; b: string | number; n: string | number }[]).map((x) => ({ table: x.t, bytes: Number(x.b), rows: Number(x.n) }));
}

export function usageLine(used: number, plan = DB_PLAN_BYTES): { mb: string; pct: number; warn: boolean } {
  const pct = plan > 0 ? Math.round((used / plan) * 100) : 0;
  return { mb: (used / 1_048_576).toFixed(0), pct, warn: pct >= 70 };
}
