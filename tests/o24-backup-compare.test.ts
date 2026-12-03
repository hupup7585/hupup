import { describe, expect, it, vi } from "vitest";

/* O24 restore gap: compare the starter-row tables with the backup (read-only), and add only missing rows on request. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { buildBackup } from "@/lib/backup";
import { compareWithBackup } from "@/lib/backup-compare";

describe("O24 compare after restore", () => {
  it("never deletes or updates", () => {
    expect(readFileSync("src/lib/backup-compare.ts", "utf8")).not.toMatch(/DELETE|UPDATE |TRUNCATE|\.delete\(|\.update\(/);
  });
  it("finds rows only in the backup, only here, and different; --add-missing adds only the missing ones", async () => {
    await db.insert(schema.customers).values([{ name: "Compare One", phone: "+18455550301" }, { name: "Compare Two", phone: "+18455550302" }]);
    const b = await buildBackup(new Date("2026-12-06T09:00:00Z"));
    const { createMemoryDb } = await import("./helpers/memory-db");
    const other = await createMemoryDb();
    const exec = other.db as never as { execute: typeof db.execute };
    const [live] = (await db.execute(sql`select id from customers order by id limit 1`)).rows as { id: number }[];
    await exec.execute(sql`insert into customers (id, name, phone) values (${live.id}, 'Changed Here', '+18455550301'), (999999, 'Only Here', '+18455550399')`);
    const before = await compareWithBackup(b.gz, ["customers"], { exec });
    const total = (await db.execute(sql`select count(*)::int as n from customers`)).rows[0] as { n: number };
    expect(before[0]).toMatchObject({ table: "customers", key: ["id"], onlyInBackup: total.n - 1, onlyHere: 1, different: 1, added: 0 });
    const after = await compareWithBackup(b.gz, ["customers"], { exec, addMissing: true });
    expect(after[0].added).toBe(total.n - 1);
    const again = await compareWithBackup(b.gz, ["customers"], { exec });
    expect(again[0]).toMatchObject({ onlyInBackup: 0, onlyHere: 1, different: 1 });
    const kept = (await exec.execute(sql`select name from customers where id = ${live.id}`)).rows[0] as { name: string };
    expect(kept.name).toBe("Changed Here");
  }, 120_000);
  it("audit Dec 3, 2026: a table that cannot be compared is reported", async () => {
    const b = await buildBackup(new Date("2026-12-06T09:00:00Z"));
    const r = await compareWithBackup(b.gz, ["no_such_table_here"]);
    expect(r).toEqual([{ table: "no_such_table_here", key: [], onlyInBackup: 0, onlyHere: 0, different: 0, added: 0, note: "not in the backup" }]);
  }, 120_000);
});
