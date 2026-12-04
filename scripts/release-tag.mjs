/**
 * New-plan item CR-B16: a release tag for the live branch's newest commit. Prints only; `--apply` adds the tag locally.
 * Pushing the tag is a separate manual step (git push origin <tag>). See docs/handover/releases-and-branches.md.
 */
import { execFileSync } from "node:child_process";

export function releaseTagName(at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at).map((x) => [x.type, x.value]));
  return `release-${p.year}-${p.month}-${p.day}-${p.hour}${p.minute}`;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const branch = "claude/nifty-mendel-7hlzdb";
  const sha = execFileSync("git", ["rev-parse", `origin/${branch}`], { encoding: "utf8" }).trim();
  const tag = releaseTagName();
  console.log(`Live branch ${branch} is at ${sha.slice(0, 8)}.`);
  console.log(`Tag: ${tag}`);
  if (process.argv.includes("--apply")) {
    execFileSync("git", ["tag", "-a", tag, sha, "-m", `Live release ${tag}`]);
    console.log(`Added ${tag} locally. To share it: git push origin ${tag}`);
  } else console.log(`To add it: node scripts/release-tag.mjs --apply`);
}
