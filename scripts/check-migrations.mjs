#!/usr/bin/env node
/**
 * O-19 (deep check, Dec 2, 2026): every database change must work with the code before it, because the live build
 * runs the migrations before `next build`, and a failed build leaves the old code running on the new database. So a
 * migration may only add (tables, columns, indexes). A DROP TABLE / COLUMN / INDEX, a RENAME, a column TYPE change or
 * SET NOT NULL fails the build, unless the file says why it is safe with a line "-- two-step: <reason>" (the code that
 * stops using the old thing went live in an earlier deploy). Re-creating a trigger or widening a check (DROP TRIGGER /
 * DROP CONSTRAINT IF EXISTS, then CREATE) is allowed. Every migration so far passes (none grandfathered).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const GRANDFATHERED = new Set([]);
export const RISKY = [
  [/\bdrop\s+table\b/i, "DROP TABLE"],
  [/\bdrop\s+column\b/i, "DROP COLUMN"],
  [/\bdrop\s+index\b/i, "DROP INDEX"],
  [/\brename\b/i, "RENAME"],
  [/\balter\s+column\s+"?\w+"?\s+(set\s+data\s+)?type\b/i, "a column TYPE change"],
  [/\bset\s+not\s+null\b/i, "SET NOT NULL"],
];

/** The problems in one migration's text (comment lines are not checked). */
export function migrationProblems(name, text) {
  if (GRANDFATHERED.has(name)) return [];
  if (/^\s*--\s*two-step:\s*\S/im.test(text)) return [];
  const code = text.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  return RISKY.filter(([re]) => re.test(code)).map(([, what]) => `${name}: ${what} (add "-- two-step: <why it is safe>" only when the code that needed it is already gone from the live site)`);
}

export function checkFolder(dir = "drizzle") {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .flatMap((f) => migrationProblems(f, readFileSync(join(dir, f), "utf8")));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const problems = checkFolder();
  if (problems.length) {
    console.error(`Migration check failed (O-19): a change the current live code may not work with.\n${problems.join("\n")}`);
    process.exit(1);
  }
  console.log("Migration check: every migration only adds.");
}
