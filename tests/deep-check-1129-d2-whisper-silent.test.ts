import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29 08:58 (D-phone-1, temporary): a staff phone that answers but presses nothing in the whisper (the
   staff member's own voicemail picks up, or they say "hello" and wait) ends its leg with the whisper's <Hangup>, exactly
   like press 2. Twilio reports that leg to the caller's Dial action as DialCallStatus "completed" (the code itself
   assumes so for press 2: tests/deep-check-m18-ring-all.test.ts "staff pressed 2"). With no key there is no rejectedAt
   mark, so operator-done treats it as a finished conversation: the caller is hung up, no next number, no voicemail,
   and staffTalked=true suppresses the missed-call alert. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAsilent", fromNumber: "+18455550777", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  alerts: [] as unknown[],
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: { data?: Record<string, unknown> } & Record<string, unknown>) => {
    const { data, ...rest } = patch;
    Object.assign(h.session, rest);
    if (data) h.session.data = { ...h.session.data, ...data };
  },
}));
vi.mock("@/lib/owner-alerts", async (orig) => ({ ...(await orig<typeof import("@/lib/owner-alerts")>()), alertMissedCall: async (a: unknown) => void h.alerts.push(a) }));

import { handleCallStatus, handleVoice } from "@/lib/ivr/flow";

const call = (action: string, body: Record<string, string> = {}, query = "", sid = "CAsilent") => handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550777" });

describe("D-phone-1: staff phone answers, nobody presses 1 or 2", () => {
  it("the whisper leg ends with a hang-up and leaves no mark on the caller's call (same ending as press 2)", async () => {
    const w = String(await call("whisper", { ParentCallSid: "CAsilent" }, "k=0", "CAleg1"));
    expect(w).toContain("<Gather");
    expect(w).toMatch(/<\/Gather>\s*<Hangup\/>$|<Hangup\/><\/Response>$/);
    expect(h.session.data.rejectedAt).toBeUndefined();
    expect(h.session.data.acceptedAt).toBeUndefined();
  });
  it("operator-done with Twilio's 'completed' for that leg must move on (next number / voicemail), not hang up on the caller", async () => {
    const xml = String(await call("operator-done", { DialCallStatus: "completed" }, "k=0&i=0"));
    // FAILS on current code: <Hangup/> (the caller is cut off; nobody talked to them)
    expect(xml).not.toContain("<Hangup/>");
  });
  it("and the Owner hears about the missed call", async () => {
    await handleCallStatus("CAsilent", "completed");
    // FAILS on current code: staffTalked=true was set, so no missed-call alert
    expect(h.alerts.length).toBe(1);
  });
});
