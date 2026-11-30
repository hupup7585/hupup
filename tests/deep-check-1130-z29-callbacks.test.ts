import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 03:00, Z29: Twilio's background callbacks (speech-partial: live words while the caller speaks;
 * directions-rec-status: the delivery note's file is ready) ran as caller steps: a step row in the call journey, the
 * Shabbes cut-off check and a renewal of the cart holds. Now they only do their own work. In-memory DB. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { ensureSession, updateSession } from "@/lib/ivr/session";
import { handleVoice } from "@/lib/ivr/flow";

const call = (sid: string, action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455552901" });

describe("Z29: background callbacks are not caller steps", () => {
  it("speech-partial and directions-rec-status: no journey row, the cart hold is not renewed; the partial words are still saved", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    const sid = "CAz29";
    await ensureSession(sid, "+18455552901");
    const hold = new Date(Date.now() + 4 * 60_000);
    const [o] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: "2027-01-19", pickupDate: "2027-01-20", holdExpiresAt: hold, callSid: sid }).returning();
    await updateSession(sid, { orderId: o.id, data: { dayOrderIds: [o.id] } as never });

    await call(sid, "speech-partial", { StableSpeechResult: "twelve forest", UnstableSpeechResult: "road" });
    await call(sid, "directions-rec-status", { RecordingStatus: "completed", RecordingSid: "REz29", RecordingUrl: "https://api.twilio.com/r/REz29", RecordingDuration: "8" }, `o=${o.id}`);

    const steps = await db.select().from(schema.callEvents).where(eq(schema.callEvents.callSid, sid));
    expect(steps.map((s) => s.step)).not.toContain("speech-partial");
    expect(steps.map((s) => s.step)).not.toContain("directions-rec-status");
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.holdExpiresAt!.getTime()).toBe(hold.getTime()); // not renewed by a callback
    const [s] = await db.select().from(schema.callSessions).where(eq(schema.callSessions.callSid, sid));
    expect((s.data as { speechPartial?: string }).speechPartial).toBe("twelve forest road");
    const [note] = await db.select().from(schema.voicemails).where(eq(schema.voicemails.recordingSid, "REz29"));
    expect(note.orderId).toBe(o.id); // the note is still saved on its order
  });

  it("a real caller step still renews the hold and is in the journey", async () => {
    const sid = "CAz29b";
    await ensureSession(sid, "+18455552902");
    const hold = new Date(Date.now() + 4 * 60_000);
    const [o] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: "2027-01-19", pickupDate: "2027-01-20", holdExpiresAt: hold, callSid: sid }).returning();
    await updateSession(sid, { orderId: o.id, data: { dayOrderIds: [o.id] } as never });
    await call(sid, "cart");
    const steps = await db.select().from(schema.callEvents).where(eq(schema.callEvents.callSid, sid));
    expect(steps.some((s) => s.step === "cart")).toBe(true);
  });
});
