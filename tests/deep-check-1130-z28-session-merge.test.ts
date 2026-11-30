import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 03:00, Z28 / Z29: a callback that runs on an older copy of the call (the call recording's status,
 * a speech partial, a recording status) wrote the whole call data back, so a key a caller step had just saved
 * (cartLeft, the cart left behind for "welcome back") could be erased. Now only the changed keys are written, merged in
 * the database. Simulated call steps on the in-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { ensureSession, getSession, updateSession } from "@/lib/ivr/session";
import { handleVoice } from "@/lib/ivr/flow";

const data = async (sid: string) => ((await db.select().from(schema.callSessions).where(eq(schema.callSessions.callSid, sid)))[0].data as Record<string, unknown>);

describe("Z28 / Z29: a late callback never erases what a caller step saved", () => {
  it("the recording callback, holding a copy read before the caller step, keeps cartLeft", async () => {
    const sid = "CAz28a";
    await ensureSession(sid, "+18455552801");
    const stale = await getSession(sid); // the callback's copy, read first
    await updateSession(sid, { data: { cartLeft: [101, 102] } as never }); // the caller step saves the cart left behind
    await updateSession(sid, { data: { recordingSid: "RE1", recordingUrl: "https://api.twilio.com/r/RE1" } as never }, stale);
    const d = await data(sid);
    expect(d.cartLeft).toEqual([101, 102]);
    expect(d.recordingSid).toBe("RE1");
  });

  it("a key set to undefined is still removed, and other keys stay", async () => {
    const sid = "CAz28b";
    await ensureSession(sid, "+18455552802");
    await updateSession(sid, { data: { name: "Yossi", nameFromDirectory: true, day: "2026-12-20" } as never });
    await updateSession(sid, { data: { name: undefined, nameFromDirectory: undefined } as never });
    const d = await data(sid);
    expect(d).not.toHaveProperty("name");
    expect(d).not.toHaveProperty("nameFromDirectory");
    expect(d.day).toBe("2026-12-20");
  });

  it("whole step: Twilio's call-recording status after the caller's cart was saved keeps the cart", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    const sid = "CAz28c";
    await ensureSession(sid, "+18455552803");
    await updateSession(sid, { orderId: null, data: { dayOrderIds: [7, 8], cartLeft: [7, 8] } as never });
    await handleVoice({ action: "call-recording", query: new URLSearchParams(), body: { CallSid: sid, RecordingStatus: "completed", RecordingSid: "RE2", RecordingUrl: "https://api.twilio.com/r/RE2" }, callSid: sid, from: "+18455552803" });
    const d = await data(sid);
    expect(d.dayOrderIds).toEqual([7, 8]);
    expect(d.cartLeft).toEqual([7, 8]);
    expect(d.recordingSid).toBe("RE2");
  });
});
