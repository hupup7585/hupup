import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";

/**
 * New plan WF-27 (Website-First p7 §6, plan item 16, Dec 3, 2026): versioned price rules, kept on each order line.
 *
 * The rules that price a line (their settings stay where they are today, in Admin):
 *  - "laserAddon" Laser add-on: the add-on packs (with and without a maze, every Nth pack off and its switches);
 *  - "laserSet" Laser tag set: the full sets and guns-only sets (every Nth pack off and its switches);
 *  - "paddleBoat" Paddle boat prices: the first and later boat prices, where the later price starts, the price table;
 *  - "catalog:<item number>" Catalog price: <item>: every other line, by the item's catalog price.
 *
 * A rule's version goes up by one each time its content changes (v1 the first time it is seen). The versions are kept
 * in app_settings (key price_rule_version:<rule id>, with each version's content and time; no new table). While the
 * switch priceRuleVersionsOn is on, every time an order's lines are priced (recalcSubtotal) each line that has no rule
 * yet, or whose price changed, gets {id, name, version, unitCents, at} in order_items.price_rule (migration 0170). A
 * line whose price did not change keeps the version it was priced with, so an old order still says v3 after the rule
 * became v4. Off (default): nothing is written or shown, as today. Nothing is ever charged or priced differently.
 */

/** orders.ts LASER_ADDONS_GROUP (kept here so this file does not load orders.ts; a test checks they agree) */
export const LASER_ADDONS_GROUP_NAME = "Laser tag add-ons";
export type RuleRef ={ id: string; name: string; version: number; unitCents: number; at: string };
type Exec = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

export const LASER_RULE_KEYS = ["laserThirdSetHalfOn", "laserPackEvery", "laserPackPercent", "laserPackOldSwitch", "laserPackCount", "laserPackHolidayOff"] as const;
export const RULE_KEYS: Record<string, readonly string[]> = {
  laserAddon: ["laserAddonPriceRules", "laserAddonsMazeOnly", ...LASER_RULE_KEYS],
  laserSet: [...LASER_RULE_KEYS],
  paddleBoat: ["paddleBoatPriceCents", "paddleBoatLaterPriceCents", "paddleBoatLaterFrom", "paddleBoatPriceMode", "paddleTierTable"],
};
export const RULE_NAMES: Record<string, string> = { laserAddon: "Laser add-on", laserSet: "Laser tag set", paddleBoat: "Paddle boat prices" };

/** Which rule prices a line, by its category (the same words pricing uses: orders.ts laserAddonPrices, isPaddleCat). */
export function ruleFor(line: { productId: number; productName: string; category: string }): { id: string; name: string } {
  if (line.category === LASER_ADDONS_GROUP_NAME) return { id: "laserAddon", name: RULE_NAMES.laserAddon };
  if (/laser/i.test(line.category)) return { id: "laserSet", name: RULE_NAMES.laserSet };
  if (/paddle/i.test(line.category)) return { id: "paddleBoat", name: RULE_NAMES.paddleBoat };
  return { id: `catalog:${line.productId}`, name: `Catalog price: ${line.productName}` };
}

/** The switch, read in the caller's own transaction. */
export async function priceRuleVersionsOn(exec: Exec): Promise<boolean> {
  return (await import("@/lib/price-pipeline")).rawSwitchOn(exec, "priceRuleVersionsOn");
}

/** A rule's content now: its Admin settings, or the item's catalog price. */
export async function ruleContent(exec: Exec, id: string): Promise<Record<string, unknown>> {
  if (id.startsWith("catalog:")) {
    const pid = Number(id.slice(8));
    const r = (await exec.execute(sql`SELECT price_cents FROM products WHERE id = ${pid}`)).rows[0] as { price_cents?: number } | undefined;
    return { priceCents: r?.price_cents === undefined ? null : Number(r.price_cents) };
  }
  const keys = RULE_KEYS[id] ?? [];
  if (!keys.length) return {};
  const rows = (await exec.execute(sql`SELECT key, value FROM app_settings WHERE key IN (${sql.join(keys.map((k) => sql`${k}`), sql`, `)})`)).rows as { key: string; value: unknown }[];
  const m = new Map(rows.map((r) => [r.key, r.value]));
  return Object.fromEntries(keys.map((k) => [k, m.has(k) ? m.get(k) : null]));
}

const hashOf = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);

/**
 * The rule's current version: v1 the first time; one more each time its content changed since the last version. Done
 * in one statement, so two orders priced at the same moment never make two versions of the same change.
 */
export async function currentRuleVersion(exec: Exec, id: string, name: string): Promise<number> {
  const content = await ruleContent(exec, id);
  const hash = hashOf(content);
  const first = JSON.stringify({ v: 1, hash, name, history: [{ v: 1, hash, content, at: new Date().toISOString() }] });
  const entry = JSON.stringify({ hash, content, at: new Date().toISOString() });
  const r = await exec.execute(sql`
    INSERT INTO app_settings (key, value, updated_at) VALUES (${`price_rule_version:${id}`}, ${first}::jsonb, now())
    ON CONFLICT (key) DO UPDATE SET
      value = CASE WHEN app_settings.value->>'hash' = ${hash} THEN app_settings.value
        ELSE jsonb_build_object(
          'v', COALESCE((app_settings.value->>'v')::int, 0) + 1,
          'hash', ${hash}::text,
          'name', ${name}::text,
          'history', COALESCE(app_settings.value->'history', '[]'::jsonb) || jsonb_build_array(${entry}::jsonb || jsonb_build_object('v', COALESCE((app_settings.value->>'v')::int, 0) + 1)))
        END,
      updated_at = CASE WHEN app_settings.value->>'hash' = ${hash} THEN app_settings.updated_at ELSE now() END
    RETURNING (value->>'v')::int AS v`);
  return Number((r.rows[0] as { v: number }).v);
}

/** Every version of a rule, oldest first (for staff). */
export async function ruleVersions(exec: Exec, id: string): Promise<{ v: number; at: string; content: unknown }[]> {
  const row = (await exec.execute(sql`SELECT value FROM app_settings WHERE key = ${`price_rule_version:${id}`} LIMIT 1`)).rows[0] as { value?: { history?: { v: number; at: string; content: unknown }[] } } | undefined;
  return row?.value?.history ?? [];
}

/**
 * Switch On: each line of the order with no rule yet, or whose price changed since it was recorded, gets the rule and
 * version that priced it now. Lines whose price stayed keep their version. Off: nothing.
 */
export async function stampLineRules(exec: Exec, orderId: number): Promise<number> {
  if (!(await priceRuleVersionsOn(exec))) return 0;
  const rows = (await exec.execute(sql`
    SELECT oi.id, oi.product_id, oi.unit_price_cents, oi.price_rule, p.name, COALESCE(c.name, '') AS cat
    FROM order_items oi JOIN products p ON p.id = oi.product_id LEFT JOIN categories c ON c.id = p.category_id
    WHERE oi.order_id = ${orderId} ORDER BY oi.id`)).rows as { id: number; product_id: number; unit_price_cents: number; price_rule: RuleRef | string | null; name: string; cat: string }[];
  const versions = new Map<string, number>();
  let n = 0;
  for (const l of rows) {
    const had = typeof l.price_rule === "string" ? (JSON.parse(l.price_rule) as RuleRef) : l.price_rule;
    if (had && had.unitCents === Number(l.unit_price_cents)) continue;
    const rule = ruleFor({ productId: Number(l.product_id), productName: String(l.name), category: String(l.cat) });
    if (!versions.has(rule.id)) versions.set(rule.id, await currentRuleVersion(exec, rule.id, rule.name));
    const ref: RuleRef = { id: rule.id, name: rule.name, version: versions.get(rule.id)!, unitCents: Number(l.unit_price_cents), at: new Date().toISOString() };
    await exec.execute(sql`UPDATE order_items SET price_rule = ${JSON.stringify(ref)}::jsonb WHERE id = ${l.id}`);
    n++;
  }
  return n;
}

/** "Laser add-on v3" */
export const ruleLabel = (r: Pick<RuleRef, "name" | "version"> | null | undefined): string | null => (r ? `${r.name} v${r.version}` : null);
