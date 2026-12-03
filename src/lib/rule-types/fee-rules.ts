import { sql } from "drizzle-orm";

/**
 * Main proof 3 (Dec 3, 2026; checklist A150, A151, A152, A164, A165, A189): automatic fees that depend on the order,
 * behind the Owner's switch feeRulesOn (Off by default = today: no such fee is ever added). The rules are the setting
 * feeRules, one a line: when, a colon, the fee's line name, = and the amount:
 *
 *   surface concrete: Hard Surface Fee = $25                       once per order on that surface (A150)
 *   surface concrete: Hard Surface Fee = $10 per item               for each unit on the order (A151)
 *   surface concrete and item Castle Bounce House: Hard Surface Fee = $10 per item     only that item's units
 *   sandbags: Sandbag Fee = $3 each                                 for each sandbag the surface rules add (A152)
 *   guests over 50: Large Party Fee = $30                           the order's guest count is above 50 (A164)
 *   guests over 15 and item Castle Bounce House: Extra Capacity Fee = $20 per item
 *   item Castle Bounce House: Cleaning Fee = $15 per item           a fee on chosen items only (A165)
 *   category Bounce Houses: Amusement Tax = 2% not taxed            a percent of those items: a special local tax (A189)
 *
 * "per item" counts the units the rule is about (all items, or the items it names); "each" counts the sandbags; a
 * percent is of the item prices the rule is about. "not taxed" at the end: no sales tax on the fee (taxed otherwise).
 * The line name is what customers see on the pay page, receipt and invoice, so the setting is customer wording: a
 * draft until the Owner approves it. Each fee is an ordinary service line: staff can take it off like any service.
 * Nothing is ever charged by itself; it only raises the amount due.
 *
 * Added on new bookings (createOrderWithItems, after the surface accessories) and, while the switch is on, when staff
 * save an order's event details (a guest count or surface typed later); a fee already on the order (same name) is
 * never added twice.
 */

type Cond = { kind: "surface"; surface: string } | { kind: "sandbags" } | { kind: "guests"; over: number } | { kind: "item"; name: string } | { kind: "category"; name: string };
type Amount = { kind: "dollars"; cents: number; per: "order" | "item" | "each" } | { kind: "percent"; value: number };
export type FeeRule = { conds: Cond[]; name: string; amount: Amount; taxed: boolean; text: string };

const on = (v: unknown) => v === true || v === "true" || v === "on";
export const feeRulesOn = (s: Record<string, unknown> | null | undefined) => on(s?.feeRulesOn);

function parseCond(t: string): Cond | string {
  const w = t.trim().replace(/\s+/g, " ");
  let m: RegExpExecArray | null;
  if ((m = /^surface (.+)$/i.exec(w))) {
    const s = m[1].trim().toLowerCase();
    const key = /^(concrete|asphalt|pavers|blacktop)$/.test(s) ? "concrete" : /^indoors?$/.test(s) ? "indoor" : s;
    if (!["grass", "concrete", "indoor", "sand", "other"].includes(key)) return `"${m[1]}" is not a surface (grass, concrete, indoor, sand or other)`;
    return { kind: "surface", surface: key };
  }
  if (/^sandbags?$/i.test(w)) return { kind: "sandbags" };
  if ((m = /^guests over (\d{1,5})$/i.exec(w))) return { kind: "guests", over: Number(m[1]) };
  if ((m = /^item (.+)$/i.exec(w))) return { kind: "item", name: m[1].trim().toLowerCase() };
  if ((m = /^category (.+)$/i.exec(w))) return { kind: "category", name: m[1].trim().toLowerCase() };
  return `"${w.slice(0, 40)}": start with surface, sandbags, guests over, item or category`;
}

/** The Owner's fee rules, read line by line; a problem names the line. */
export function parseFeeRules(raw: unknown): { rules: FeeRule[]; problem: string | null } {
  const rules: FeeRule[] = [];
  const ls = String(raw ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  for (const [i, l] of ls.entries()) {
    if (l.length > 200 || /[<>]/.test(l)) return { rules, problem: `Line ${i + 1}: up to 200 characters, without < or >.` };
    const m = /^(.+?):\s*(.+?)\s*=\s*(.+)$/.exec(l);
    if (!m) return { rules, problem: `Line ${i + 1}: write when, a colon, the fee's name, = and the amount, for example surface concrete: Hard Surface Fee = $25.` };
    const conds: Cond[] = [];
    for (const part of m[1].split(/\s+and\s+/i)) {
      const c = parseCond(part);
      if (typeof c === "string") return { rules, problem: `Line ${i + 1}: ${c}.` };
      conds.push(c);
    }
    const name = m[2].replace(/\s+/g, " ").trim();
    if (!name || name.length > 80) return { rules, problem: `Line ${i + 1}: the fee's name is needed (up to 80 characters).` };
    let rest = m[3].trim();
    const taxed = !/\s+not taxed$/i.test(rest);
    rest = rest.replace(/\s+not taxed$/i, "").trim();
    const a = /^\$\s*(\d{1,5}(?:\.\d{1,2})?)(?:\s+(per item|each))?$|^(\d{1,2}(?:\.\d{1,3})?)\s*%$/i.exec(rest);
    if (!a) return { rules, problem: `Line ${i + 1}: the amount is a dollar amount like $25 (then per item or each if needed) or a percent like 2%.` };
    let amount: Amount;
    if (a[3] !== undefined) {
      const v = Number(a[3]);
      if (!(v > 0 && v <= 50)) return { rules, problem: `Line ${i + 1}: the percent must be more than 0 and at most 50.` };
      amount = { kind: "percent", value: v };
    } else {
      const cents = Math.round(Number(a[1]) * 100);
      if (cents <= 0) return { rules, problem: `Line ${i + 1}: the amount must be more than $0.` };
      const per = (a[2] ?? "").toLowerCase();
      if (per === "each" && !conds.some((c) => c.kind === "sandbags")) return { rules, problem: `Line ${i + 1}: "each" counts sandbags; use per item for items.` };
      amount = { kind: "dollars", cents, per: per === "per item" ? "item" : per === "each" ? "each" : "order" };
    }
    rules.push({ conds, name, amount, taxed, text: l });
  }
  return { rules, problem: null };
}

export const checkFeeRules = (v: string): string | null => parseFeeRules(v).problem;

export type FeeOrder = { surfaceKey: string | null; guests: number | null; sandbags: number; lines: { name: string; category: string; qty: number; cents: number }[] };

/** The fee lines this order gets under the rules (switch Off = none). */
export function feeLinesFor(s: Record<string, unknown>, o: FeeOrder): { name: string; amountCents: number; taxable: boolean; why: string }[] {
  if (!feeRulesOn(s)) return [];
  const out: { name: string; amountCents: number; taxable: boolean; why: string }[] = [];
  for (const r of parseFeeRules(s.feeRules).rules) {
    let fits = true;
    let ls = o.lines.filter((l) => l.qty > 0);
    for (const c of r.conds) {
      if (c.kind === "surface") fits &&= o.surfaceKey === c.surface;
      else if (c.kind === "sandbags") fits &&= o.sandbags > 0;
      else if (c.kind === "guests") fits &&= o.guests !== null && o.guests > c.over;
      else if (c.kind === "item") ls = ls.filter((l) => l.name.trim().toLowerCase() === c.name);
      else ls = ls.filter((l) => l.category.trim().toLowerCase() === c.name);
    }
    const narrowed = r.conds.some((c) => c.kind === "item" || c.kind === "category");
    if (!fits || (narrowed && !ls.length)) continue;
    const units = ls.reduce((n, l) => n + l.qty, 0);
    const cents =
      r.amount.kind === "percent"
        ? Math.round((ls.reduce((n, l) => n + l.cents, 0) * r.amount.value) / 100)
        : r.amount.per === "item"
          ? r.amount.cents * units
          : r.amount.per === "each"
            ? r.amount.cents * o.sandbags
            : r.amount.cents;
    if (cents > 0 && !out.some((x) => x.name.toLowerCase() === r.name.toLowerCase())) out.push({ name: r.name, amountCents: cents, taxable: r.taxed, why: r.text });
  }
  return out;
}

type Exec = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

/** What the rules need to know about one order. */
export async function feeOrderOf(tx: Exec, orderId: number): Promise<FeeOrder | null> {
  const o = (await tx.execute(sql`SELECT event_details FROM orders WHERE id = ${orderId}`)).rows[0] as { event_details: Record<string, unknown> | null } | undefined;
  if (!o) return null;
  const ev = o.event_details ?? {};
  const ls = (await tx.execute(sql`SELECT p.name, COALESCE(c.name, '') AS cat, oi.qty, oi.qty * oi.unit_price_cents AS cents FROM order_items oi JOIN products p ON p.id = oi.product_id LEFT JOIN categories c ON c.id = p.category_id WHERE oi.order_id = ${orderId} ORDER BY oi.id`)).rows as { name: string; cat: string; qty: number; cents: number | string }[];
  const acc = Array.isArray(ev.surfaceAccessories) ? (ev.surfaceAccessories as { name?: string; qty?: number }[]) : [];
  const { surfaceOf } = await import("@/lib/surface-rules");
  const g = /^\d{1,5}$/.test(String(ev.guests ?? "")) ? Number(ev.guests) : null;
  return {
    surfaceKey: (typeof ev.surfaceKey === "string" ? ev.surfaceKey : null) ?? surfaceOf(ev.surface),
    guests: g,
    sandbags: acc.filter((a) => /sandbag/i.test(String(a.name ?? ""))).reduce((n, a) => n + Number(a.qty ?? 0), 0),
    lines: ls.map((l) => ({ name: String(l.name), category: String(l.cat), qty: Number(l.qty), cents: Number(l.cents) })),
  };
}

async function settingsOf(tx: Exec): Promise<Record<string, unknown>> {
  const rows = (await tx.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('feeRulesOn', 'feeRules')`)).rows as { key: string; value: unknown }[];
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

/** On a new booking, inside its transaction: adds the fee lines; returns the amount added (0 = none, as today). */
export async function addFeeRulesInTx(tx: Exec, orderId: number): Promise<number> {
  const s = await settingsOf(tx);
  if (!feeRulesOn(s)) return 0;
  const o = await feeOrderOf(tx, orderId);
  const fees = o ? feeLinesFor(s, o) : [];
  let total = 0;
  for (const f of fees) {
    await tx.execute(sql`INSERT INTO order_services (order_id, name, amount_cents, taxable) VALUES (${orderId}, ${f.name}, ${f.amountCents}, ${f.taxable})`);
    total += f.amountCents;
  }
  if (total) await tx.execute(sql`UPDATE orders SET services_cents = COALESCE(services_cents, 0) + ${total} WHERE id = ${orderId}`);
  return total;
}

/**
 * After staff save an order's event details (switch on): adds the fees the order now fits that are not on it yet (by
 * name), through the usual Add Service step (its totals, log and history). Never removes or changes a line.
 */
export async function addMissingFeeRules(orderId: number, userId: number | null): Promise<string[]> {
  const { db } = await import("@/lib/db");
  const exec = db as unknown as Exec;
  const s = await settingsOf(exec);
  if (!feeRulesOn(s)) return [];
  const o = await feeOrderOf(exec, orderId);
  if (!o) return [];
  const have = new Set(((await exec.execute(sql`SELECT name FROM order_services WHERE order_id = ${orderId}`)).rows as { name: string }[]).map((r) => r.name.toLowerCase()));
  const { addService } = await import("@/lib/order-services");
  const added: string[] = [];
  for (const f of feeLinesFor(s, o)) {
    if (have.has(f.name.toLowerCase())) continue;
    await addService(orderId, { name: f.name, amount: (f.amountCents / 100).toFixed(2), taxable: f.taxable }, userId);
    added.push(f.name);
  }
  return added;
}
