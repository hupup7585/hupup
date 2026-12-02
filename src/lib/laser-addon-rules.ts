import { sql } from "drizzle-orm";

/**
 * Laser tag add-on prices (new plan item 52, Abraham, Dec 2, 2026, 1:34 AM ET): Catalog, each add-on.
 *  - "Only with a maze" On/Off (laserAddonsMazeOnly, On = as today): Off lets a booking take an add-on pack without an
 *    inflatable maze (it is then priced at its "without a maze" price).
 *  - Each add-on's price with a maze and without one (laserAddonPriceRules, by item id). Blank = as today: with a
 *    maze, the item's catalog price; without one, the matching guns-only set's price (same pack size).
 */
export type AddonRule = { withMaze?: number; noMaze?: number };
type Exec = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

export function parseAddonRules(raw: unknown): Record<string, AddonRule> {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = v.trim() ? JSON.parse(v) : {};
    } catch {
      return {};
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, AddonRule> = {};
  const ok = (n: unknown) => (Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 1_000_000 ? (n as number) : undefined);
  for (const [k, r] of Object.entries(v as Record<string, unknown>)) {
    if (!/^\d+$/.test(k) || !r || typeof r !== "object") continue;
    const withMaze = ok((r as AddonRule).withMaze);
    const noMaze = ok((r as AddonRule).noMaze);
    if (withMaze !== undefined || noMaze !== undefined) out[k] = { ...(withMaze !== undefined ? { withMaze } : {}), ...(noMaze !== undefined ? { noMaze } : {}) };
  }
  return out;
}

const valueOf = async (exec: Exec, key: string) => ((await exec.execute(sql`SELECT value FROM app_settings WHERE key = ${key} LIMIT 1`)).rows[0] as { value?: unknown } | undefined)?.value;

export async function addonRules(exec: Exec): Promise<Record<string, AddonRule>> {
  return parseAddonRules(await valueOf(exec, "laserAddonPriceRules"));
}

/** On (as today) unless the Owner turned it off. */
export async function addonsNeedMaze(exec: Exec): Promise<boolean> {
  const v = await valueOf(exec, "laserAddonsMazeOnly");
  return !(v === false || v === "false");
}
