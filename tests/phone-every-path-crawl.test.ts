import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Long list item 4 (Abraham, Dec 2, 2026, 8:20 PM ET): a full simulated-call run of every phone menu path. Starting
 * from a fresh call, every key (0-9, star, pound, and no key; speech menus get a spoken answer) is pressed on every
 * menu the walk can reach, and each new menu is walked the same way. Every call is played the way Twilio plays it
 * (tests/helpers/call-driver.ts). A path must never crash, never play the tech_error line, never dead-end and never
 * loop. Clock: an ordinary open weekday, Tuesday, January 12, 2027, 12:00 PM New York time. Typing screens also get
 * real answers (a date, a zip, a house number, a phone number). The suite runs 700 calls; after each merge the full
 * run is CRAWL_MAX_CALLS=2500 CRAWL_MAX_DEPTH=14 (Dec 3, 2026: 1,167 calls, 88 menus, no problems).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { simulateCall, transcript, type CallResult } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "*", "#", null] as const;
const MAX_CALLS = Number(process.env.CRAWL_MAX_CALLS ?? 700);
const MAX_DEPTH = Number(process.env.CRAWL_MAX_DEPTH ?? 12);

let n = 0;
const play = async (keys: (string | null)[]): Promise<CallResult> => {
  const t0 = Date.now();
  const r = await simulateCall({
    sid: `CAcrawl${++n}`,
    from: `+184555${String(70000 + (n % 29000)).padStart(5, "0")}`,
    keys,
    maxSteps: 250,
    before: () => {
      vi.setSystemTime(new Date(Date.now() + 4000));
      process.env.HUP_CALENDAR_NOW = new Date().toISOString();
    },
  });
  vi.setSystemTime(new Date(t0));
  process.env.HUP_CALENDAR_NOW = new Date(t0).toISOString();
  return r;
};
/** The menu a call stopped at: its step name and the names (not values) of its address parts. */
const where = (r: CallResult) => {
  const s = r.steps.at(-1)!;
  const names = [...new URLSearchParams(s.query).keys()].sort().join(",");
  const speech = /<Gather\b[^>]*input="[^"]*speech/.test(s.xml);
  const g = s.xml.match(/<Gather\b[^>]*>/)?.[0] ?? "";
  const typing = /numDigits="([2-9]|\d{2,})"/.test(g) || /finishOnKey="#"/.test(g);
  return { key: `${s.action}?${names}`, speech, typing };
};

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z"));
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

describe("long list item 4: every phone menu path, every key", () => {
  it(
    "no path crashes, plays tech_error, dead-ends or loops",
    async () => {
      const seen = new Map<string, (string | null)[]>();
      const problems: string[] = [];
      const queue: { keys: (string | null)[]; speech: boolean; typing: boolean }[] = [{ keys: [], speech: false, typing: false }];
      let calls = 0;
      // long list B (Dec 3, 2026): every call step the crawl reached, to list the key steps it never reached
      const actions = new Set<string>();
      const first = await play([]);
      first.steps.forEach((x) => actions.add(x.action));
      calls++;
      const w0 = where(first);
      seen.set(w0.key, []);
      queue[0].speech = w0.speech;
      while (queue.length && calls < MAX_CALLS) {
        const { keys: prefix, speech, typing } = queue.shift()!;
        if (prefix.length >= MAX_DEPTH) continue;
        // typing screens also get real answers: a date (Jan 19), a local zip, a house number, a phone number
        const typed = typing ? ["0119", "10950", "12", "8455551234", "1#"] : [];
        const tries: (string | null)[] = speech ? ["say:Main Street", null, "1", "*"] : [...KEYS, ...typed];
        for (const k of tries) {
          if (calls >= MAX_CALLS) break;
          const keys = [...prefix, k];
          const r = await play(keys);
          r.steps.forEach((x) => actions.add(x.action));
          calls++;
          if (r.problems.length || r.ended === "loop" || r.ended === "dead_end") {
            problems.push(`[${keys.map((x) => x ?? "-").join(" ")}] ${r.ended}: ${r.problems.join("; ")}\n${transcript(r).split("\n").slice(-4).join("\n")}`);
            continue;
          }
          if (r.ended !== "script_done") continue;
          const w = where(r);
          if (!seen.has(w.key)) {
            seen.set(w.key, keys);
            queue.push({ keys, speech: w.speech, typing: w.typing });
          }
        }
      }
      console.log(`CRAWL calls=${calls} menus=${seen.size} problems=${problems.length}`);
      const { SCREEN_BY_CHOICE } = await import("@/lib/ivr/screens");
      const unreached = Object.keys(SCREEN_BY_CHOICE).filter((c) => !actions.has(c)).sort();
      if (process.env.CRAWL_REPORT) (await import("node:fs")).writeFileSync(process.env.CRAWL_REPORT, `calls ${calls}, steps ${actions.size}\nkey steps never reached:\n${unreached.join("\n")}\n`);
      for (const p of problems.slice(0, 25)) console.log("PROBLEM", p);
      expect(seen.size).toBeGreaterThan(20);
      expect(problems).toEqual([]);
    },
    3_600_000, // Main, Dec 4, 2026: about 34 min under 4-shard load in the section full runs (was 30 min)
  );

  // Long list B (Dec 3, 2026): the first crawl is breadth first and seldom reaches the checkout. This one starts from every
  // point along a booking (item added, then each checkout step: name, house, street, zip, unit, directions, phone, pay)
  // and tries every key (and typed answers) a few steps on from there
  it(
    "from every checkout step: no path crashes, plays tech_error, dead-ends or loops",
    async () => {
      const BOOK = ["1", "1", "1", null, "1", "0119", "2", "9", "1", "0"]; // as board-dc2-ocean-two-day-call: two days, 200 ocean balls, checkout
      const CHECKOUT = ["1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];
      const seeds = [BOOK, ...CHECKOUT.map((_, i) => [...BOOK, ...CHECKOUT.slice(0, i + 1)])];
      const budget = Number(process.env.CRAWL_DEEP_CALLS ?? 600);
      const extra = Number(process.env.CRAWL_DEEP_DEPTH ?? 2);
      const actions = new Set<string>();
      const problems: string[] = [];
      const seen = new Set<string>();
      let calls = 0;
      const queue = seeds.map((keys) => ({ keys: keys as (string | null)[], left: extra }));
      while (queue.length && calls < budget) {
        const { keys: prefix, left } = queue.shift()!;
        const base = await play(prefix);
        calls++;
        base.steps.forEach((x) => actions.add(x.action));
        const w0 = where(base);
        const tries: (string | null)[] = w0.speech ? ["say:Main Street", null, "1", "*"] : [...KEYS, ...(w0.typing ? ["0119", "10950", "12", "8455551234", "1#"] : [])];
        for (const k of tries) {
          if (calls >= budget) break;
          const keys = [...prefix, k];
          const r = await play(keys);
          calls++;
          r.steps.forEach((x) => actions.add(x.action));
          if (r.problems.length || r.ended === "loop" || r.ended === "dead_end") {
            problems.push(`[${keys.map((x) => x ?? "-").join(" ")}] ${r.ended}: ${r.problems.join("; ")}\n${transcript(r).split("\n").slice(-4).join("\n")}`);
            continue;
          }
          const w = where(r);
          if (r.ended === "script_done" && left > 1 && !seen.has(w.key)) {
            seen.add(w.key);
            queue.push({ keys, left: left - 1 });
          }
        }
      }
      const { SCREEN_BY_CHOICE } = await import("@/lib/ivr/screens");
      const unreached = Object.keys(SCREEN_BY_CHOICE).filter((c) => !actions.has(c)).sort();
      console.log(`DEEP CRAWL calls=${calls} steps=${actions.size} problems=${problems.length}`);
      if (process.env.CRAWL_REPORT) (await import("node:fs")).writeFileSync(`${process.env.CRAWL_REPORT}.deep`, `calls ${calls}, steps ${actions.size}\nkey steps never reached:\n${unreached.join("\n")}\n`);
      for (const p of problems.slice(0, 25)) console.log("PROBLEM", p);
      expect(actions.has("addr-zip-choice") || actions.has("addr-zip-heard")).toBe(true);
      expect(problems).toEqual([]);
    },
    3_600_000, // Main, Dec 4, 2026: about 34 min under 4-shard load in the section full runs (was 30 min)
  );
});
