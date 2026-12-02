import "dotenv/config";
import { dbWriteSkipReason } from "./db-guard";

/** One-time order fixes Abraham approved (src/lib/data-fixes.ts). Live builds only; never stops a deploy. */
async function main() {
  const skip = dbWriteSkipReason();
  if (skip) return console.log(skip);
  if (!process.env.DATABASE_URL) return console.log("No DATABASE_URL set - skipping order fixes.");
  const { runDataFixes } = await import("../src/lib/data-fixes");
  const out = await runDataFixes();
  console.log(out.length ? `Order fixes:\n${out.join("\n")}` : "Order fixes: nothing new to run.");
  const { closeDb } = await import("../src/lib/db");
  await closeDb();
}

main().catch((e) => {
  console.error("Order fixes not run:", (e as Error).message);
});
