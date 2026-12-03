import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { allHandoverDocs } from "../scripts/handover-docs-lib";

/* O61-O63: the handover documents match the code. Out of date? Run: npx tsx scripts/handover-docs.ts */
describe("handover documents", () => {
  it("are up to date with the database, the settings keys and the screens", async () => {
    const client = new PGlite();
    await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
    const docs = await allHandoverDocs((s) => client.query(s) as never);
    for (const [path, text] of Object.entries(docs)) expect(readFileSync(path, "utf8"), `${path} is out of date: run npx tsx scripts/handover-docs.ts`).toBe(text);
    expect(docs["docs/handover/database-dictionary.md"]).toMatch(/## orders/);
    expect(docs["docs/handover/environment-variables.md"]).toMatch(/\| DATABASE_URL \|/);
    expect(docs["docs/handover/environment-variables.md"]).not.toMatch(/=|postgres:\/\//); // names only, never a value
    const keys = docs["docs/handover/settings-keys.md"]; // plan O62: names only
    expect(keys).toMatch(/\| inboundQuietDays \| Owner alerts: days without an info@ email/);
    expect(keys).toMatch(/\| weatherAlertDays \| .* \| System \| All Settings \|/);
    expect(keys).not.toMatch(/SECRET|_KEY \|/);
    expect(docs["docs/handover/test-evidence.md"]).toMatch(/## Open Defects/); // plan O66
    expect(docs["docs/handover/roles-and-screens.md"]).toMatch(/\| \/admin\/settings \| yes \|/);
  }, 120_000);
});
