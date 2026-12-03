// O66 (Phase 1; Website-First p11 "test evidence"; Complete Rental System p17): turns a vitest JSON report into
// docs/handover/test-evidence.md (date, commit, totals, and each Phase 1 item's test file with its result).
// Use: npx vitest run --reporter=json --outputFile=/tmp/vitest.json && node scripts/test-evidence.mjs /tmp/vitest.json
import { readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";

const file = process.argv[2];
if (!file) {
  console.error("Give the vitest JSON report: node scripts/test-evidence.mjs /tmp/vitest.json");
  process.exit(1);
}
const r = JSON.parse(readFileSync(file, "utf8"));
let commit = "unknown";
try {
  commit = execSync("git rev-parse --short HEAD").toString().trim();
} catch {}
const when = new Date().toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
const files = (r.testResults ?? []).map((t) => ({ name: String(t.name).replace(/^.*?\/tests\//, "tests/"), ok: t.status === "passed", tests: (t.assertionResults ?? []).length, failed: (t.assertionResults ?? []).filter((a) => a.status === "failed").length }));
const items = files.filter((f) => /tests\/o\d+[-a-z0-9]*\.test\.ts$/.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
let out = `# Test Evidence\n\nMade by \`node scripts/test-evidence.mjs\` from a full test run. Run it again after each release.\n\n`;
out += `- When: ${when} (Eastern)\n- Commit: ${commit}\n- Test files: ${r.numPassedTestSuites ?? "?"} passed, ${r.numFailedTestSuites ?? "?"} failed\n- Tests: ${r.numPassedTests ?? "?"} passed, ${r.numFailedTests ?? "?"} failed, ${r.numPendingTests ?? 0} skipped\n\n`;
out += `## Phase 1 items (Other)\n\n| Test file | Tests | Result |\n| --- | --- | --- |\n`;
for (const f of items) out += `| ${f.name} | ${f.tests} | ${f.ok ? "passed" : `FAILED (${f.failed})`} |\n`;
const bad = files.filter((f) => !f.ok);
if (bad.length) out += `\n## Failed files\n\n${bad.map((f) => `- ${f.name}`).join("\n")}\n`;
writeFileSync("docs/handover/test-evidence.md", out);
console.log(`Wrote docs/handover/test-evidence.md (${files.length} files, ${bad.length} failed).`);
