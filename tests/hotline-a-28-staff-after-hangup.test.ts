import { beforeAll, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A item 28: a staff member pressing 1 just after the caller hung up was "joined" to an empty queue.
   Before joining, the caller is checked: Twilio says the call ended, or the queue exit already marked the caller gone,
   then the staff call simply ends. A caller still waiting is joined as before. Simulated calls, real call sessions. */
const h = vi.hoisted(() => ({
  created: [] as { to: string }[],
  callerStatus: "in-progress",
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true, effectiveLine: () => ({ on: true, schedule: {} }) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true }));
vi.mock("@/lib/jewish-calendar", async (orig) => ({
  ...(await orig<typeof import("@/lib/jewish-calendar")>()),
  isShabbosOrYomTov: () => false,
  erevCandleLighting: () => null,
  bookingLock: () => ({ locked: false, opensAt: null }),
}));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({
    calls: Object.assign(
      (sid: string) => ({
        update: async () => ({}),
        fetch: async () => ({ sid, status: sid.startsWith("CAcaller") ? h.callerStatus : "in-progress" }),
      }),
      { create: async (p: { to: string }) => (h.created.push(p), { sid: `CAst${h.created.length}` }) },
    ),
  }),
}));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";

const call = (sid: string, action: string, body: Record<string, string> = {}, q = "", legSid = sid) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: legSid, ...body }, callSid: legSid, from: "+18455550628" });

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
  await db.insert(schema.musicTracks).values({ name: "2 Phone Holding Music", pieces: 3, pieceSeconds: 8, complete: true });
  await saveSetting("staffHoldMusicOn", true);
  await saveSetting("ringTargets5" as never, "Office | +18455550101 | 20" as never);
  await saveSetting("ringMode5" as never, "sequential" as never);
});

async function waiting(callerSid: string) {
  await call(callerSid, "incoming");
  const xml = await call(callerSid, "ring", {}, "k=5");
  expect(xml).toContain("<Enqueue");
}

describe("Hotline A item 28: staff press 1 after the caller hung up", () => {
  it("Twilio says the caller's call ended (the queue exit not here yet): the staff call ends, never an empty join", async () => {
    await waiting("CAcaller1");
    h.callerStatus = "completed";
    const xml = await call("CAcaller1", "staff-leg-accept", { Digits: "1" }, "c=CAcaller1&k=5", "CAst1");
    expect(xml).not.toContain("<Queue>");
    expect(xml).toContain("<Hangup/>");
  });
  it("the queue exit already said the caller hung up: the staff call ends", async () => {
    h.callerStatus = "in-progress"; // Twilio's own status can lag
    await waiting("CAcaller2");
    await call("CAcaller2", "staff-queue-exit", { QueueResult: "hangup" }, "k=5");
    const xml = await call("CAcaller2", "staff-leg-accept", { Digits: "1" }, "c=CAcaller2&k=5", "CAst2");
    expect(xml).not.toContain("<Queue>");
  });
  it("a caller still waiting is joined as before", async () => {
    h.callerStatus = "in-progress";
    await waiting("CAcaller3");
    const xml = await call("CAcaller3", "staff-leg-accept", { Digits: "1" }, "c=CAcaller3&k=5", "CAst3");
    expect(xml).toContain("<Queue>");
  });
});
