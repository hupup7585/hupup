/** Writes the handover documents (see scripts/handover-docs-lib.ts). Uses an in-memory database: never the live one. */
import { writeFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { allHandoverDocs } from "./handover-docs-lib";

async function main() {
  const client = new PGlite();
  await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  const docs = await allHandoverDocs((s) => client.query(s) as never);
  for (const [path, text] of Object.entries(docs)) writeFileSync(path, text);
  console.log(`Wrote ${Object.keys(docs).length} handover documents.`);
}
void main();
