import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Whole simulated calls with staff answering (ring all: the staff phone hears who is calling, presses 1 to take the call or 2 to pass) (Admin session, Nov 29, 2026, phone only, tests only) (deep check Nov 29, 2026, phone only, Hark for Abraham). Each call is
 * played the way Twilio plays it (tests/helpers/call-driver.ts): every Redirect followed, every menu answered with the
 * scripted key (null = no key), every Dial and Record answered. A call must never crash (tech_error), never dead-end
 * (a step with no way on), never loop, and must end with a hang-up or with the caller still on a menu.
 * The clock is an ordinary open weekday: Tuesday, January 12, 2027, 12:00 PM New York time.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { mkdirSync, writeFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript, type CallResult } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

const OUT = process.env.PHONE_CALLS_OUT; // optional: write every transcript there (for review)
let n = 0;
const run = async (name: string, keys: (string | null)[], extra: Partial<Parameters<typeof simulateCall>[0]> = {}): Promise<CallResult> => {
  // each step takes a few seconds of the caller's time (the no-key and silence rules count real seconds)
  const t0 = Date.now();
  const r = await simulateCall({ sid: `CAfull${++n}`, from: `+184555${String(60000 + n).padStart(5, "0")}`, keys, before: () => { vi.setSystemTime(new Date(Date.now() + 8000)); process.env.HUP_CALENDAR_NOW = new Date().toISOString(); }, ...extra });
  vi.setSystemTime(new Date(t0));
  process.env.HUP_CALENDAR_NOW = new Date(t0).toISOString();
  if (OUT) writeFileSync(`${OUT}/${String(n).padStart(3, "0")}-${name.replace(/[^a-z0-9]+/gi, "-")}.txt`, `${r.ended}\n${r.problems.join("\n")}\n${transcript(r)}\n`);
  return r;
};
const ok = (r: CallResult) => {
  expect(r.problems, transcript(r)).toEqual([]);
  expect(["hangup", "script_done"], transcript(r)).toContain(r.ended);
};
const visited = (r: CallResult) => r.steps.map((s) => s.action);
const heard = (r: CallResult) => r.steps.flatMap((s) => s.said).join(" ");

// up to the cart with one item: book (1), category, item, date, confirm
const SOFT_HOP = ["1", "1", "1", null, "1", "0119", "1"];
// checkout: name, house, zip, street, no unit, address correct, no instructions, text updates, terms
const CHECKOUT = ["0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  if (OUT) mkdirSync(OUT, { recursive: true });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z"));
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z"; // the business calendar follows the call's clock
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});


beforeAll(async () => {
  await db.insert(schema.adminUsers).values([
    { email: "a-ring@example.com", phone: "+18455559201", name: "Avi", role: "secretary", active: true },
    { email: "b-ring@example.com", phone: "+18455559202", name: "Leah", role: "secretary", active: true },
  ]);
});
import { handleVoice } from "@/lib/ivr/flow";

/** The staff phone's own leg: it hears the whisper (who is calling), then presses `key` (null = nothing). */
async function staffLeg(parent: string, leg: string, key: string | null) {
  const w = await handleVoice({ action: "whisper", query: new URLSearchParams("k=0"), body: { CallSid: leg, ParentCallSid: parent, From: "+18455560001" }, callSid: leg, from: "+18455560001" });
  expect(w, "whisper").toMatch(/<Gather|<Say|<Play/);
  if (key === null) return w;
  const g = w.match(/<Gather\b[^>]*\baction="([^"]+)"/);
  const q = g ? decodeURIComponent(g[1].replace(/&amp;/g, "&")).split("?")[1] ?? "" : "k=0";
  return handleVoice({ action: "whisper-accept", query: new URLSearchParams(q), body: { CallSid: leg, ParentCallSid: parent, Digits: key, To: "+18455559201" }, callSid: leg, from: "+18455560001" });
}

/* New plan (Rental spec 10.2, checklist #26-28, Dec 3, 2026): the phones rung and who answered are kept on the call;
   the Staff Calls card (Admin "callStatsMore", off) counts them. */
import { staffCallStats } from "@/lib/call-analytics";
import { recentCalls } from "@/lib/admin-queries";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

const session = async (sid: string) => (await db.select().from(schema.callSessions).where(eq(schema.callSessions.callSid, sid)))[0];

describe("ring log and staff statistics", () => {
  it("a call that rang staff keeps every phone rung, the first ring time, and who answered", async () => {
    const sid = "CAstats1";
    let legs = 0;
    const r = await run("stats-take", ["0", null, null, null, null], {
      sid,
      dial: () => ({ DialCallStatus: legs > 0 ? "completed" : "no-answer" }),
      before: async (action) => {
        vi.setSystemTime(new Date(Date.now() + 8000));
        process.env.HUP_CALENDAR_NOW = new Date().toISOString();
        if (action === "operator-done" && legs === 0) {
          legs++;
          await staffLeg(sid, `${sid}-staff`, "1");
        }
      },
    });
    ok(r);
    const s = await session(sid);
    expect(s.data.firstRingAt).toBeTypeOf("number");
    expect((s.data.rang ?? []).length).toBeGreaterThan(0);
    expect(s.data.answeredBy).toBe("+18455559201");
    expect(s.data.answeredAt! - s.data.firstRingAt!).toBeGreaterThanOrEqual(0);
    const row = (await recentCalls(100)).find((c) => c.call_sid === sid)!;
    expect(row.answered_by).toBe("+18455559201");
    expect(row.rang?.length).toBeGreaterThan(0);
  });
  it("nobody answers: rung, not answered", async () => {
    const r = await run("stats-none", ["0", null, "1", null, null], { sid: "CAstats2", dial: () => ({ DialCallStatus: "no-answer" }) });
    ok(r);
    const s = await session("CAstats2");
    expect(s.data.firstRingAt).toBeTypeOf("number");
    expect(s.data.answeredBy).toBeUndefined();
  });
  it("the Staff Calls numbers", async () => {
    const st = await staffCallStats(3650, new Date(Date.now() + 86_400_000));
    expect(st.rung).toBeGreaterThanOrEqual(2);
    expect(st.answered).toBeGreaterThanOrEqual(1);
    expect(st.avgAnswerSeconds).not.toBeNull();
    const avi = st.perStaff.find((p) => p.phone === "+18455559201");
    expect(avi?.answered).toBeGreaterThanOrEqual(1);
  });
  it("the card's switch is in Admin, off by default", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).callStatsMore).toBe(false);
    expect(configDef("callStatsMore")?.label).toBe("Dashboard: Staff Calls Card");
  });
});
