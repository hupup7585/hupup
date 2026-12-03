import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/*
 * Website-First p9 and Complete Rental System p15 (Books plan B2, N26; Dec 3, 2026): no automatic deletion of financial
 * records. No code in the app deletes rows from the books, payments, refunds, disputes, payouts, reconciliations, paid
 * services or the Activity log; records follow the accountant's retention guidance and are kept.
 */
const schemaSrc = readFileSync("src/lib/db/schema.ts", "utf8");
const FIN = /^(book_|order_payments|order_refunds|order_disputes|refund_requests|stripe_payouts|paid_services|audit_log|payment)/;
const tables = [...schemaSrc.matchAll(/export const (\w+) = pgTable\(\s*"([a-z_]+)"/g)].filter((m) => FIN.test(m[2])).map((m) => ({ key: m[1], name: m[2] }));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

describe("Books plan B2: financial records are never deleted by the app", () => {
  it("finds the financial tables", () => {
    expect(tables.map((t) => t.name)).toEqual(expect.arrayContaining(["book_entries", "order_refunds", "refund_requests", "book_reconciliations", "audit_log"]));
  });
  it("no code deletes from them", () => {
    const bad: string[] = [];
    for (const f of files("src")) {
      const s = readFileSync(f, "utf8");
      for (const t of tables) {
        if (s.includes(`.delete(schema.${t.key})`) || new RegExp(`DELETE\\s+FROM\\s+"?${t.name}\\b`, "i").test(s) || new RegExp(`TRUNCATE[^;]*\\b${t.name}\\b`, "i").test(s)) bad.push(`${f}: ${t.name}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
