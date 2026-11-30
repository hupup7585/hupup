import { describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30, 11:58, B26 (Admin / Bookkeeping, claimed by the Admin session):
 *  - methodsList was an exported server action with no sign-in check (anyone could call it); it had no caller: removed;
 *  - bank import kept only one of two identical real lines (two $5.00 charges at the same shop the same day); now each
 *    line counts, and importing the same file again still adds nothing.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/books", async (orig) => ({ ...(await orig<typeof import("@/lib/books")>()), requireBooks: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }), headers: async () => new Headers() }));

import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { importStatementAction } from "@/app/admin/(app)/bookkeeping/actions";

const csv = ["Date,Description,Amount", "11/27/2026,CORNER CAFE,-5.00", "11/27/2026,CORNER CAFE,-5.00", "11/28/2026,SOLA DEPOSIT,230.38", ""].join("\n");
const upload = (text: string) => {
  const f = new FormData();
  f.set("file", new File([text], "statement.csv", { type: "text/csv" }));
  f.set("account", "bank");
  return importStatementAction(f);
};
const cafe = async () => (await db.select().from(schema.bookBankLines).where(eq(schema.bookBankLines.description, "CORNER CAFE"))).length;

describe("B26", () => {
  it("two identical real lines are both kept; the same file imported again adds nothing", async () => {
    await upload(csv);
    expect(await cafe()).toBe(2);
    await upload(csv);
    expect(await cafe()).toBe(2);
    expect((await db.select().from(schema.bookBankLines)).length).toBe(3);
    // a later statement with a third cafe charge that day adds just that one
    await upload(csv.replace("11/28/2026,SOLA", "11/27/2026,CORNER CAFE,-5.00\n11/28/2026,SOLA"));
    expect(await cafe()).toBe(3);
  });
  it("methodsList (an exported action with no sign-in) is gone", () => {
    expect(readFileSync("src/app/admin/(app)/bookkeeping/actions.ts", "utf8")).not.toContain("export async function methodsList");
  });
});
