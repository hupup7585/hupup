/**
 * Key 8 live ring-list check (CLAUDE.md key 8 rule). Read-only: it reads the saved settings from the database
 * DATABASE_URL points at and prints who main-menu key 8 (schools, corporate events and organizations) rings, in
 * order, with only the last four digits of each phone. It changes nothing, dials nothing and sends nothing.
 *
 *   DATABASE_URL=<live database> npx tsx scripts/key8-ring-list.ts
 */
import "dotenv/config";
import { getSettings } from "@/lib/settings";
import { ringListFor, last4, extensionLabel } from "@/lib/ivr/routing";

export async function key8RingList() {
  const s = await getSettings();
  const list = ringListFor(s as never, "8");
  return {
    line: extensionLabel(s as never, "8"),
    mode: list.mode,
    usesOperatorList: list.usesOperatorList,
    targets: list.targets.map((t, i) => `${i + 1}. ${t.label} ${last4(t.phone)} (${t.ringSeconds} s)`),
  };
}

if (process.argv[1]?.endsWith("key8-ring-list.ts")) {
  key8RingList()
    .then((r) => {
      console.log(`Key 8: ${r.line}`);
      console.log(`Ring mode: ${r.mode}${r.usesOperatorList ? " (the operator list)" : ""}`);
      console.log(r.targets.length ? r.targets.join("\n") : "No phones: callers go to the key 8 voicemail box");
      process.exit(0);
    })
    .catch((e) => {
      console.error("Key 8 ring-list check failed:", (e as Error).message);
      process.exit(1);
    });
}
