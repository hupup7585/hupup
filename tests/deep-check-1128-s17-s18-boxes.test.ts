import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 28, 2026:
 * S17 line 8 (schools and corporate, no extension number) gets a box named by its line name, never "Extension , ...".
 * S18 bookings key 0 after hours and the Shabbes closed message put the message in the Main box when the extension
 *     box is switched off (the same rule as the voicemail step, Batch 3 item 26b); the greeting is unchanged. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { boxForKey, mainBox } from "@/lib/voicemail";

const SID = "CAs17s18";
const call = (action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: SID, ...body }, callSid: SID, from: "+18455550146" });
const recordBox = (xml: string) => Number(xml.match(/vm-recorded\?b=(\d+)/)?.[1]);

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T20:00:00Z")); // Tuesday 3 PM ET: customer service closed
  await call("incoming");
});

describe("deep check Nov 28 S17: the line 8 box name", () => {
  it("is the line's name, with no empty extension number", async () => {
    const b = await boxForKey("8", "Schools and Corporate Orders");
    expect(b.name).toBe("Schools and Corporate Orders");
    const four = await boxForKey("4", "Customer Service");
    expect(four.name).toBe("Extension 3, Customer Service");
  });
});

describe("deep check Nov 28 S18: switched-off box after a closed greeting", () => {
  it("bookings key 0 after hours: the customer service box while on, Main once it is switched off", async () => {
    const cs = await boxForKey("4");
    expect(recordBox(await call("cs-closed"))).toBe(cs.id);
    await db.update(schema.voicemailBoxes).set({ enabled: false }).where(eq(schema.voicemailBoxes.id, cs.id));
    const main = await mainBox();
    expect(recordBox(await call("cs-closed"))).toBe(main.id);
    await db.update(schema.voicemailBoxes).set({ enabled: true }).where(eq(schema.voicemailBoxes.id, cs.id));
  });
  it("Shabbes closed message, after a key: box 9 while on, Main once it is switched off", async () => {
    vi.setSystemTime(new Date("2026-12-05T17:00:00Z")); // Shabbes noon
    const b9 = await boxForKey("9");
    expect(recordBox(await call("closed-key", { Digits: "#" }))).toBe(b9.id);
    await db.update(schema.voicemailBoxes).set({ enabled: false }).where(eq(schema.voicemailBoxes.id, b9.id));
    const main = await mainBox();
    expect(recordBox(await call("closed-key", { Digits: "#" }))).toBe(main.id);
  });
});

describe("deep check Nov 29 T17: the box AND Main both switched off", () => {
  it("bookings key 0 after hours and the Shabbes closed message: the safety line and the call ends, nothing recorded", async () => {
    const main = await mainBox();
    const cs = await boxForKey("4");
    const b9 = await boxForKey("9");
    await db.update(schema.voicemailBoxes).set({ enabled: false }).where(eq(schema.voicemailBoxes.id, main.id));
    await db.update(schema.voicemailBoxes).set({ enabled: false }).where(eq(schema.voicemailBoxes.id, cs.id));
    await db.update(schema.voicemailBoxes).set({ enabled: false }).where(eq(schema.voicemailBoxes.id, b9.id));
    vi.setSystemTime(new Date("2026-12-01T20:00:00Z"));
    const a = await call("cs-closed");
    expect(a).not.toContain("<Record");
    expect(a).toMatch(/<Hangup\/>/);
    vi.setSystemTime(new Date("2026-12-05T17:00:00Z"));
    const b = await call("closed-key", { Digits: "#" });
    expect(b).not.toContain("<Record");
    expect(b).toMatch(/<Hangup\/>/);
    for (const id of [main.id, cs.id, b9.id]) await db.update(schema.voicemailBoxes).set({ enabled: true }).where(eq(schema.voicemailBoxes.id, id));
  });
});
