/**
 * Plan O68: the website speed check. Free, run by hand (for example once a month):
 *   npx tsx scripts/page-speed.ts https://hupupattractions.com [targetSeconds]
 * Loads each public page on a phone-sized screen (Playwright's iPhone 13) and prints its load time, marking pages
 * slower than the target (the Admin setting pageLoadTargetSeconds; pass it here, blank = no target). Reads only.
 */
import { SPEED_PAGES, judgeSpeed, targetSecondsOf, type SpeedResult } from "../src/lib/page-speed";

type Pw = { chromium: { launch(): Promise<any> }; devices: Record<string, object> }; // eslint-disable-line @typescript-eslint/no-explicit-any

async function main() {
  // Playwright is not a project dependency (it is installed where the check is run), so it is loaded by name
  const pwName = "playwright";
  const { createRequire } = await import("node:module");
  const { chromium, devices } = createRequire(`${process.cwd()}/`)(pwName) as Pw;
const [base, targetArg] = process.argv.slice(2);
if (!base) {
  console.error("Usage: npx tsx scripts/page-speed.ts <site address> [target seconds]");
  process.exit(2);
}
const browser = await chromium.launch();
const results: SpeedResult[] = [];
try {
  for (const path of SPEED_PAGES) {
    const ctx = await browser.newContext({ ...devices["iPhone 13"] });
    const page = await ctx.newPage();
    const t = Date.now();
    try {
      const res = await page.goto(base.replace(/\/$/, "") + path, { waitUntil: "load", timeout: 30_000 });
      const status = res?.status() ?? 0;
      if (status === 404) results.push({ path, ms: null, error: "switched off on this site", off: true });
      else results.push(status > 0 && status < 400 ? { path, ms: Date.now() - t } : { path, ms: null, error: `status ${status}` });
    } catch (e) {
      results.push({ path, ms: null, error: (e as Error).message.split("\n")[0] });
    }
    await ctx.close();
  }
} finally {
  await browser.close();
}
const { lines, summary } = judgeSpeed(results, targetSecondsOf(targetArg));
for (const l of lines) console.log(`${l.off ? "off " : l.slow ? "slow" : "ok  "}  ${l.path.padEnd(12)} ${l.ms === null ? l.error : (l.ms / 1000).toFixed(2) + " s"}`);
console.log(summary);
}
void main();
