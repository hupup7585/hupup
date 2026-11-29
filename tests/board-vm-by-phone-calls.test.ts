import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Whole simulated calls through voicemail by phone (*74) with messages in the box (Admin session, Nov 29, 2026, phone only, tests only) (deep check Nov 29, 2026, phone only, Hark for Abraham). Each call is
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


let boxNumber = "";
let boxId = 0;
beforeAll(async () => {
  const [u] = await db.insert(schema.adminUsers).values({ email: "owner-vm2@example.com", phone: "+18455559101", name: "Owner", role: "owner", active: true }).returning();
  await db.insert(schema.adminUsers).values({ email: "sec-vm2@example.com", phone: "+18455559102", name: "Leah", role: "secretary", active: true });
  const { ensurePersonalBoxes, setBoxPin } = await import("@/lib/vm-boxes");
  const boxes = await ensurePersonalBoxes();
  const mine = boxes.find((b) => b.ownerUserId === u.id)!;
  boxNumber = mine.boxNumber!;
  boxId = mine.id;
  await setBoxPin(mine.id, "4321");
  for (const [i, from] of ["+18455551201", "+18455551202"].entries())
    await db.insert(schema.voicemails).values({ boxId, callSid: `CAvmmsg${i}`, fromNumber: from, recordingSid: `REvm${i}`, recordingUrl: `https://api.twilio.com/rec/REvm${i}`, durationSec: 12, state: "submitted" } as never);
});
const LOGIN = () => ["9", "*74", boxNumber, "4321"];

const reached = new Set<string>();
const go = async (name: string, keys: (string | null)[]) => {
  const r = await run(name, keys, { record: () => ({ RecordingUrl: "https://api.twilio.com/rec/REnew", RecordingSid: `REnew${name}`, RecordingDuration: "4" }) });
  ok(r);
  for (const a of visited(r)) reached.add(a);
  return r;
};

describe("voicemail by phone (*74), a box with messages", () => {
  it("during a message: each key", async () => {
    for (const k of ["1", "2", "3", "5", "9", "#", "*", "4"]) await go(`vmx-during-${k}`, [...LOGIN(), "1", k, null, null, null]);
  });
  it("after a message: each key", async () => {
    for (const k of ["4", "5", "6", "8", "9", "#", "*", "0"]) await go(`vmx-after-${k}`, [...LOGIN(), "1", null, null, k, null, null, null]);
  });
  it("forward: to a staff box, with and without a note", async () => {
    await go("vmx-fwd-1", [...LOGIN(), "1", null, null, "6", "1", null, null, null, null]);
    await go("vmx-fwd-2", [...LOGIN(), "1", null, null, "6", "1", "1", null, "1", null, null]);
    await go("vmx-fwd-3", [...LOGIN(), "1", null, null, "6", "2", null, null, null]);
  });
  it("reply, erase (and keep / confirm)", async () => {
    await go("vmx-reply", [...LOGIN(), "1", null, null, "8", "1", null, "1", null, null]);
    await go("vmx-erase", [...LOGIN(), "1", null, null, "7", "1", null, null]);
    await go("vmx-erase-2", [...LOGIN(), "1", null, null, "7", "2", null, null]);
  });
  it("the box main menu: each key", async () => {
    for (const k of ["2", "3", "4", "5", "6", "8", "*", "#", "7"]) await go(`vmx-main-${k}`, [...LOGIN(), k, null, null, null, null]);
  });
  it("greetings and personal options: record a greeting, a new password (twice, then saved)", async () => {
    await go("vmx-greet", [...LOGIN(), "4", "1", null, "1", null, null]);
    await go("vmx-np", [...LOGIN(), "5", "1", "5678", "5678", null, null]);
    await go("vmx-np-back", [...["9", "*74", boxNumber, "5678"], "5", "1", "4321", "4321", null, null]);
  });
  it("send a message to another box", async () => {
    await go("vmx-send", [...LOGIN(), "2", "1", null, "1", null, null]);
  });
  it("(the steps reached)", () => {
    console.log("REACHED", [...reached].filter((a) => a.startsWith("vm")).sort().join(" "));
  });
});
