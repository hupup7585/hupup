/**
 * CR-B144 (register proof pass, Dec 3, 2026): slow-query watch on System Status, behind slowQueryWatchOn (Off).
 * Reads Postgres's own statistics (pg_stat_statements, free on Neon: it is turned on with
 * "CREATE EXTENSION IF NOT EXISTS pg_stat_statements;" in the Neon SQL editor). Without it the section says how to
 * turn it on; nothing fails. Only the query shape (with $1, $2 in place of values) is shown, never customer data.
 * The slowest queries at or over slowQueryMs (default 500 ms on average) are listed, with how often they ran.
 */
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export type SlowQuery = { query: string; calls: number; meanMs: number; totalMs: number };
export const SLOW_ENABLE_SQL = "CREATE EXTENSION IF NOT EXISTS pg_stat_statements;";

export function slowMsOf(v: unknown): number {
  const n = Math.round(Number(String(v ?? "").trim()));
  return Number.isFinite(n) && n >= 10 && n <= 60000 ? n : 500;
}

/** The slowest queries, or null when the statistics are not turned on. */
export async function slowQueries(minMs: number, limit = 10): Promise<SlowQuery[] | null> {
  try {
    const r = await db.execute(sql`SELECT query, calls::int AS calls, mean_exec_time AS mean, total_exec_time AS total FROM pg_stat_statements WHERE mean_exec_time >= ${minMs} AND query NOT ILIKE '%pg_stat_statements%' ORDER BY mean_exec_time DESC LIMIT ${limit}`);
    return (r.rows as { query: string; calls: number; mean: number; total: number }[]).map((x) => ({ query: String(x.query).replace(/\s+/g, " ").slice(0, 300), calls: Number(x.calls), meanMs: Math.round(Number(x.mean)), totalMs: Math.round(Number(x.total)) }));
  } catch {
    return null;
  }
}
