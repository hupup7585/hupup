import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/* Deep check 06:00 M59: migration 0075 was edited after its first commit; 0105 makes sure the live database has the
   column whichever version of 0075 it ran, and is safe to run on a database that already has it. */
const sql = readFileSync("drizzle/0105_phonepay_unclear_refs_ensure.sql", "utf8");
const statements = sql.split("--> statement-breakpoint").map((s) => s.replace(/^--.*$/gm, "").trim()).filter(Boolean);
const cols = async (client: { query: (q: string) => Promise<{ rows: unknown[] }> }) =>
  ((await client.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'phonepay_attempts'`)).rows as { column_name: string }[]).map((r) => r.column_name);

describe("migration 0105 (M59)", () => {
  it("adds unclear_refs to a database that ran the first version of 0075, and changes nothing when run again", async () => {
    const { createMemoryDb } = await import("./helpers/memory-db");
    const { client } = await createMemoryDb(); // every migration applied, 0105 included
    expect(await cols(client)).toContain("unclear_refs");
    // the live database if it ran 0075 before 6418e76: no unclear_refs column
    await client.query(`ALTER TABLE "phonepay_attempts" DROP COLUMN "unclear_refs"`);
    expect(await cols(client)).not.toContain("unclear_refs");
    for (const s of statements) await client.query(s);
    expect(await cols(client)).toContain("unclear_refs");
    for (const s of statements) await client.query(s); // a second run is harmless
    expect(await cols(client)).toEqual(expect.arrayContaining(["unclear_refs", "caller_phone", "sola_seen"]));
  });
  it("is additive only and dated after every earlier migration", () => {
    expect(statements.join("\n")).not.toMatch(/\bDROP\b|\bRENAME\b|\bDELETE\b|\bUPDATE\b/i); // the statements, not the comment
    const entries = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")).entries as { tag: string; when: number }[];
    const me = entries.find((e) => e.tag === "0105_phonepay_unclear_refs_ensure")!;
    expect(me).toBeTruthy();
    expect(entries.filter((e) => e !== me).every((e) => e.when < me.when)).toBe(true);
  });
});
