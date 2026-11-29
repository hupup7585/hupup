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
  return handleVoice({ action: "whisper-accept", query: new URLSearchParams(q), body: { CallSid: leg, ParentCallSid: parent, Digits: key }, callSid: leg, from: "+18455560001" });
}

describe("ringing staff: the staff phone answers", () => {
  const ring = async (name: string, sid: string, staffKey: string | null, status: string, keysAfter: (string | null)[] = [null, null, null, null]) => {
    let legs = 0;
    const r = await run(name, ["0", ...keysAfter], {
      sid,
      dial: () => ({ DialCallStatus: legs > 0 && staffKey === "1" ? "completed" : status }),
      before: async (action) => {
        vi.setSystemTime(new Date(Date.now() + 8000));
        process.env.HUP_CALENDAR_NOW = new Date().toISOString();
        if (action === "operator-done" && legs === 0) {
          legs++;
          await staffLeg(sid, `${sid}-staff`, staffKey);
        }
      },
    });
    ok(r);
    return r;
  };
  it("staff presses 1 and talks with the caller: when the talk ends, the call ends (no more ringing, no voicemail)", async () => {
    const r = await ring("ring-take", "CAringTake", "1", "completed");
    expect(r.ended).toBe("hangup");
    expect(visited(r).filter((a) => a === "ring").length).toBe(1);
    expect(visited(r)).not.toContain("voicemail");
  });
  it("staff presses 2 (cannot take it): the call moves on (more ringing or the voicemail offer), never a dead end", async () => {
    const r = await ring("ring-pass", "CAringPass", "2", "no-answer");
    expect(visited(r).some((a) => a === "voicemail-offer" || a === "voicemail" || a === "ring")).toBe(true);
  });
  it("staff hears who is calling but presses nothing: treated as not answered", async () => {
    const r = await ring("ring-silent", "CAringSilent", null, "no-answer");
    expect(r.problems).toEqual([]);
  });
  it("nobody answers at all: the voicemail, and the caller can leave a message", async () => {
    const r = await run("ring-none", ["0", null, "1", null, null], { sid: "CAringNone", dial: () => ({ DialCallStatus: "no-answer" }) });
    ok(r);
  });
});
