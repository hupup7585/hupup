/**
 * CR-B141 (Dec 3, 2026): the load test before launch. Free, run by hand; Node's own fetch, no outside service.
 *
 *   npx tsx scripts/load-test.ts [site address] [--requests 200] [--concurrency 5] [--targets "page p95: 1500, errors: 1"]
 *
 * The site address defaults to a local `next start` (http://localhost:3000); a preview address works too. The live
 * site (hupupattractions.com) is refused unless --i-know-this-is-production is passed.
 *
 * Read only: it calls only GET routes from ROUTES in src/lib/load-test.ts (the home page, item pages linked from it,
 * /api/health and the public catalog route). It never calls booking, payment, phone, text or cron routes, never
 * creates an order and never sends a message. It prints p50, p95 and p99 and the error rate, and compares them with
 * the targets in docs/performance-targets.md (or --targets: the Admin setting loadTestTargets, blank = the defaults).
 * Exit code 1 when a target is missed.
 */
import { judgeLoad, parseLoadTargets, refuseTarget, runLoad, summarize } from "../src/lib/load-test";

function arg(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  if (i >= 0) return args[i + 1];
  return args.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1);
}

async function main() {
  const args = process.argv.slice(2);
  const valued = new Set(["--requests", "--concurrency", "--targets"]);
  const base = args.find((a, i) => !a.startsWith("--") && !valued.has(args[i - 1] ?? "")) ?? "http://localhost:3000";
  const production = args.includes("--i-know-this-is-production");
  const why = refuseTarget(base, { production, extraProductionHosts: (process.env.LOAD_TEST_PRODUCTION_HOSTS ?? "").split(",") });
  if (why) {
    console.error(`Refused: ${why}`);
    process.exit(2);
  }
  const requests = Number(arg(args, "--requests") ?? 200);
  const concurrency = Number(arg(args, "--concurrency") ?? 5);
  const targets = parseLoadTargets(arg(args, "--targets") ?? "");
  console.log(`Load test: ${base}, ${requests} GET requests, ${concurrency} at a time${production ? " (production, by request)" : ""}.`);
  const samples = await runLoad({ base, requests, concurrency });
  const byPath = new Map<string, number>();
  for (const s of samples) byPath.set(s.path, (byPath.get(s.path) ?? 0) + 1);
  for (const [p, n] of byPath) console.log(`  ${p.padEnd(32)} ${n} requests${samples.some((s) => s.path === p && s.off) ? " (switched off on this site: not judged)" : ""}`);
  const { lines, pass } = judgeLoad(summarize(samples), targets);
  for (const l of lines) console.log(l);
  console.log(pass ? "All targets met." : "Some targets were missed (see OVER above).");
  process.exit(pass ? 0 : 1);
}
void main();
