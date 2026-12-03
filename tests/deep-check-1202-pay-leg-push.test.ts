import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026, item 12 (M): the call to Sola checked every second whether the hold line had ended (one full
   request a second, up to 60 a card try). Option payLegJoinMode = "push": the hold line's end moves the Sola call on
   (Twilio REST), only once it has finished its key tones; it still checks every 5 seconds in case that fails.
   Default "poll" = today. */
const h = vi.hoisted(() => ({ updates: [] as { sid: string; url: string }[], fail: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({
    calls: (sid: string) => ({
      update: async (p: { url: string }) => {
        if (h.fail) throw new Error("Twilio down");
        h.updates.push({ sid, url: p.url });
        return {};
      },
    }),
  }),
}));

import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";

const call = (sid: string, action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550635" });
const newTry = async (sid: string, leg: string) => (await db.insert(schema.phonepayAttempts).values({ callSid: sid, amountCents: 15000, startedAt: new Date(), tryNumber: 1, payLegSid: leg } as never).returning())[0];
const holdLine = (sid: string, a: number) => call(sid, "music", { QueueTime: "0" }, { place: "pay", a: String(a) });
const pauseOf = (x: string) => Number(/<Pause length="(\d+)"/.exec(x)?.[1] ?? 0);

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});

describe("deep check Dec 2 item 12: how the call to Sola joins", () => {
  it("default is today's: poll, a check every second, nobody moved", async () => {
    expect((SETTING_DEFAULTS as unknown as Record<string, unknown>).payLegJoinMode).toBe("poll");
    await call("CAp1", "incoming");
    const a = await newTry("CAp1", "CAleg1");
    await holdLine("CAp1", a.id);
    const w = await call("CAleg1", "pay-leg-wait", {}, { a: String(a.id) });
    expect(pauseOf(w)).toBe(1);
    expect(w).toContain("n=1");
    await holdLine("CAp1", a.id); // the line finished
    expect(h.updates).toEqual([]);
  });
  it("push: checks every 5 seconds, and the line's end moves the waiting Sola call on at once", async () => {
    await saveSetting("payLegJoinMode", "push");
    await call("CAp2", "incoming");
    const a = await newTry("CAp2", "CAleg2");
    await holdLine("CAp2", a.id); // the hold line starts
    const w = await call("CAleg2", "pay-leg-wait", {}, { a: String(a.id) });
    expect(pauseOf(w)).toBe(5);
    expect(w).toContain("n=5");
    expect(pauseOf(await call("CAleg2", "pay-leg-wait", {}, { a: String(a.id), n: "58" }))).toBe(2); // never past the longest wait
    await holdLine("CAp2", a.id); // the line finished
    expect(h.updates).toEqual([{ sid: "CAleg2", url: `https://hupup.example/api/voice/pay-leg-wait?a=${a.id}&n=999` }]);
    expect(await call("CAleg2", "pay-leg-wait", {}, { a: String(a.id), n: "999" })).toContain("<Queue");
  });
  it("push: never moves the Sola call while it still keys the code and amount", async () => {
    h.updates = [];
    await call("CAp3", "incoming");
    const a = await newTry("CAp3", "CAleg3");
    await holdLine("CAp3", a.id);
    await holdLine("CAp3", a.id); // the line ends before the Sola call reached its wait
    expect(h.updates).toEqual([]);
    expect(await call("CAleg3", "pay-leg-wait", {}, { a: String(a.id) })).toContain("<Queue"); // it joins on arrival
  });
  it("push: if moving it fails, the call still goes on, and the 5-second check joins it", async () => {
    h.updates = [];
    h.fail = true;
    await call("CAp4", "incoming");
    const a = await newTry("CAp4", "CAleg4");
    await holdLine("CAp4", a.id);
    await call("CAleg4", "pay-leg-wait", {}, { a: String(a.id) });
    const end = await holdLine("CAp4", a.id);
    expect(end).toContain("<Response");
    expect(await call("CAleg4", "pay-leg-wait", {}, { a: String(a.id), n: "5" })).toContain("<Queue");
    h.fail = false;
  });
});
