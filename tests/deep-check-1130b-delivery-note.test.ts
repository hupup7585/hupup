import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
/* dc1130b proofs for decision 13.3 (ae700070):
   1) a delivery note longer than one minute is sent whole to Google's SYNCHRONOUS v1 speech:recognize, which only
      accepts up to 1 minute of audio (Google answers 400 "Sync input too long"); the phone allows 180 s by default
      (timerDirectionsMax), so every note over 60 s ends "failed" with no transcript. The fake Google below answers
      exactly as the documented limit does.
   2) a caller with two rental days: the note is saved only on the first day's order; the second day's order (its own
      delivery, own delivery list row) has no note. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAdc13", fromNumber: "+18455550199", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "carted" },
  later: [] as (() => Promise<unknown>)[],
  google: [] as number[],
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
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAdc13", ...body }, callSid: "CAdc13", from: "+18455550199" });
const env = { ...process.env };
const REC = "https://api.twilio.com/2010-04-01/Accounts/ACtest/Recordings/REdc13";
/** an 8 kHz, 16-bit mono WAV of this many seconds (Twilio's .wav) */
const wav = (secs: number) => {
  const data = Buffer.alloc(secs * 8000 * 2);
  const hdr = Buffer.alloc(44);
  hdr.write("RIFF", 0); hdr.writeUInt32LE(36 + data.length, 4); hdr.write("WAVE", 8); hdr.write("fmt ", 12);
  hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(1, 22); hdr.writeUInt32LE(8000, 24); hdr.writeUInt32LE(16000, 28); hdr.writeUInt16LE(2, 32); hdr.writeUInt16LE(16, 34);
  hdr.write("data", 36); hdr.writeUInt32LE(data.length, 40);
  return Buffer.concat([hdr, data]);
};
let o1 = 0;
let o2 = 0;
let secs = 120;

beforeAll(async () => {
  Object.assign(process.env, { PUBLIC_BASE_URL: "https://hupup.example", TWILIO_ACCOUNT_SID: "ACtest", TWILIO_AUTH_TOKEN: "test", GOOGLE_STT_API_KEY: "k", GOOGLE_TTS_API_KEY: "k" });
  vi.stubGlobal("fetch", async (u: string, init?: { body?: string }) => {
    if (String(u).startsWith("https://api.twilio.com/")) return new Response(wav(secs));
    if (String(u).includes("speech.googleapis.com/v1/speech:recognize")) {
      const audio = Buffer.from(JSON.parse(String(init?.body)).audio.content, "base64");
      const seconds = (audio.length - 44) / 16000;
      h.google.push(seconds);
      // Google's documented limit for the synchronous method
      if (seconds > 60) return new Response(JSON.stringify({ error: { code: 400, message: "Sync input too long. For audio longer than 1 min use LongRunningRecognize with a 'uri' parameter." } }), { status: 400 });
      return new Response(JSON.stringify({ results: [{ alternatives: [{ transcript: "Ring the side door" }] }] }));
    }
    return new Response("", { status: 404 });
  });
  const [c] = await db.insert(schema.customers).values({ phone: "+18455550199", name: "Test Caller" }).returning();
  const [a] = await db.insert(schema.orders).values({ customerId: c.id, channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", status: "HOLD", deliveryAddress: "12 Forest Rd, Monroe, NY 10950", callSid: "CAdc13" }).returning();
  const [b] = await db.insert(schema.orders).values({ customerId: c.id, channel: "PHONE", eventDate: "2026-12-23", pickupDate: "2026-12-24", status: "HOLD", deliveryAddress: "12 Forest Rd, Monroe, NY 10950", callSid: "CAdc13" }).returning();
  const [p] = await db.select().from(schema.products).limit(1);
  let pid = p?.id;
  if (!pid) {
    const [cat] = await db.insert(schema.categories).values({ name: "Jumping Balloons" } as never).returning();
    const [np] = await db.insert(schema.products).values({ name: "Soft Hop", categoryId: cat.id, priceCents: 16500, quantity: 1 } as never).returning();
    pid = np.id;
  }
  for (const id of [a.id, b.id]) await db.insert(schema.orderItems).values({ orderId: id, productId: pid, qty: 1, unitPriceCents: 16500 } as never);
  o1 = a.id;
  o2 = b.id;
  h.session.orderId = b.id;
  h.session.data = { dayOrderIds: [a.id, b.id] };
});
afterAll(() => {
  vi.unstubAllGlobals();
  for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "GOOGLE_STT_API_KEY", "GOOGLE_TTS_API_KEY"]) {
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
});

describe("Deep check Nov 30 (06:15 merge, decision 13.3): delivery note", () => {
  it("a 2-minute note (the phone allows 3) gets its transcript", async () => {
    secs = 120;
    const rec = await call("directions-record");
    const o = /directions-rec-status\?o=(\d+)/.exec(rec)![1];
    await call("directions-recorded", { RecordingSid: "REdc13", RecordingUrl: REC, RecordingDuration: "120" }, `o=${o}`);
    await call("directions-rec-status", { RecordingStatus: "completed", RecordingSid: "REdc13", RecordingUrl: REC, RecordingDuration: "120" }, `o=${o}`);
    for (const fn of h.later.splice(0)) await fn();
    const [row] = await db.select().from(schema.voicemails).where(eq(schema.voicemails.recordingSid, "REdc13"));
    expect(row.transcriptionStatus).toBe("completed");
  });
  it("two rental days: the note is on both days' orders (each day is its own delivery)", async () => {
    secs = 30;
    const rec = await call("directions-record");
    const o = /directions-rec-status\?o=(\d+)/.exec(rec)![1];
    await call("directions-recorded", { RecordingSid: "REdc13b", RecordingUrl: REC, RecordingDuration: "30" }, `o=${o}`);
    await call("directions-rec-status", { RecordingStatus: "completed", RecordingSid: "REdc13b", RecordingUrl: REC, RecordingDuration: "30" }, `o=${o}`);
    for (const fn of h.later.splice(0)) await fn();
    const refs = async (id: number) => (await deliveryInstructionsFor(id, { role: "owner" })).map((v) => v.recordingSid);
    expect(await refs(o1)).toContain("REdc13b");
    expect(await refs(o2), "second day's order").toContain("REdc13b");
  });
});
