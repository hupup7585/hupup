import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/* Decision 13.3 (Abraham, Nov 30, 2026, 10:44 PM ET), phone side: a recorded delivery note is saved as a note on its
 * order: the audio file plus the speech-to-text transcript. Simulated call: box 34 key 1, the caller records, presses
 * pound, then Twilio's recording callback arrives (twice, as Twilio may retry). In-memory DB; Twilio and Google faked. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAd133", fromNumber: "+18455550133", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "carted" },
  later: [] as (() => Promise<unknown>)[],
  google: 0,
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/speech-to-text", async (orig) => ({ ...(await orig<typeof import("@/lib/speech-to-text")>()), runLater: (fn: () => Promise<unknown>) => h.later.push(fn) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { deliveryInstructionsFor } from "@/lib/voicemail";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAd133", ...body }, callSid: "CAd133", from: "+18455550133" });
const env = { ...process.env };
const REC = "https://api.twilio.com/2010-04-01/Accounts/ACtest/Recordings/REd133";
let orderId = 0;

beforeAll(async () => {
  Object.assign(process.env, { PUBLIC_BASE_URL: "https://hupup.example", TWILIO_ACCOUNT_SID: "ACtest", TWILIO_AUTH_TOKEN: "test", GOOGLE_STT_API_KEY: "k", GOOGLE_TTS_API_KEY: "k" });
  vi.stubGlobal("fetch", async (u: string) => {
    if (String(u).startsWith("https://api.twilio.com/")) return new Response(Buffer.from("RIFFwav"));
    if (String(u).startsWith("https://speech.googleapis.com/")) {
      h.google++;
      return new Response(JSON.stringify({ results: [{ alternatives: [{ transcript: "Set it up in the back yard, ring the side door" }] }] }));
    }
    return new Response("", { status: 404 });
  });
  const [c] = await db.insert(schema.customers).values({ phone: "+18455550133", name: "Test Caller" }).returning();
  const [o] = await db.insert(schema.orders).values({ customerId: c.id, channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", status: "HOLD", deliveryAddress: "12 Forest Rd, Monroe, NY 10950" }).returning();
  orderId = o.id;
  h.session.orderId = o.id;
});
afterAll(() => {
  vi.unstubAllGlobals();
  for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "GOOGLE_STT_API_KEY", "GOOGLE_TTS_API_KEY"]) {
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
});

describe("decision 13.3: a recorded delivery note is saved on its order with its transcript", () => {
  it("simulated call: record, pound, the file is ready; the order has the audio and the words, typed up once", async () => {
    const rec = await call("directions-record");
    expect(rec).toContain(`directions-rec-status?o=${orderId}`);
    await call("directions-recorded", { RecordingSid: "REd133", RecordingUrl: REC, RecordingDuration: "9" }, `o=${orderId}`);
    // Twilio's callback, then a retry of it
    await call("directions-rec-status", { RecordingStatus: "completed", RecordingSid: "REd133", RecordingUrl: REC, RecordingDuration: "9" }, `o=${orderId}`);
    await call("directions-rec-status", { RecordingStatus: "completed", RecordingSid: "REd133", RecordingUrl: REC, RecordingDuration: "9" }, `o=${orderId}`);
    for (const fn of h.later.splice(0)) await fn();
    const notes = await deliveryInstructionsFor(orderId, { role: "owner" });
    expect(notes).toHaveLength(1);
    expect(notes[0].recordingUrl).toBe(REC); // the audio file
    expect(notes[0].transcription).toBe("Set it up in the back yard, ring the side door"); // the transcript
    expect(notes[0].transcriptionStatus).toBe("completed");
    expect(h.google).toBe(1); // never typed up twice
  });

  it("without a speech-to-text key the note keeps its audio and nothing is sent to Google", async () => {
    delete process.env.GOOGLE_STT_API_KEY;
    delete process.env.GOOGLE_TTS_API_KEY;
    await call("directions-rec-status", { RecordingStatus: "completed", RecordingSid: "REd134", RecordingUrl: `${REC}4`, RecordingDuration: "5" }, `o=${orderId}`);
    for (const fn of h.later.splice(0)) await fn();
    const [row] = await db.select().from(schema.voicemails).where(eq(schema.voicemails.recordingSid, "REd134"));
    expect(row.orderId).toBe(orderId);
    expect(row.transcriptionStatus).toBe("off");
    expect(h.google).toBe(1);
  });
});
