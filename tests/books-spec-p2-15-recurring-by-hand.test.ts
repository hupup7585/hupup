import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Books Spec P2-15 and P5-13 (Dec 3, 2026): recurring items and batch invoices need a preview and a person's OK.
 * Today a recurring expense or bill is recorded only when a person presses Record on Bookkeeping, Expenses (one at a
 * time, with its amount shown), and there are no recurring or batch invoices. This keeps it that way: only the
 * Bookkeeping actions move a recurring item, and no scheduled job touches recurring items or makes invoices.
 */
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : /\.tsx?$/.test(f) ? [join(d, f)] : []));

describe("Books Spec P2-15: recurring items are recorded by a person", () => {
  it("only the Bookkeeping actions move a recurring item's next date or make a bill from it", () => {
    const writers = walk("src").filter((f) => /update\(schema\.bookRecurring\)|recurringId: r\.id/.test(readFileSync(f, "utf8")));
    expect(writers).toEqual([join("src/app/admin/(app)/bookkeeping/actions.ts")]);
  });

  it("recording runs only through the signed-in Books action (run), one item at a time", () => {
    const src = readFileSync("src/app/admin/(app)/bookkeeping/actions.ts", "utf8");
    const body = src.slice(src.indexOf("export async function recordRecurringAction"), src.indexOf("export async function stopRecurringAction"));
    expect(body).toContain('return run("expenses"');
    expect(body).toContain('Number(s(f, "id"))');
    expect(body).not.toMatch(/for \(|\.map\(/);
  });

  it("no scheduled job records recurring items or makes invoices", () => {
    for (const f of walk("src/app/api/cron")) {
      const t = readFileSync(f, "utf8");
      expect(t, f).not.toMatch(/bookRecurring|recordRecurring|createDoc|bookInvoices|bookBills/);
    }
  });
});
