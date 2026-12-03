import { describe, expect, it, vi } from "vitest";

/* A24 (Complete Rental System checklist p.23, Abraham's approved list Dec 3, 2026): call transcription. Off; costs money
   per minute. Only with call recording on. Typed up once, shown in the Call Log, removed with the recording. */
const h = vi.hoisted(() => ({ recognized: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/speech-to-text", async (orig) => ({
  ...(await orig<typeof import("@/lib/speech-to-text")>()),
  sttActive: () => true,
  fetchRecordingWav: async () => Buffer.from("wav"),
  wavPieces: (b: Buffer) => [b, b],
  recognize: async () => (h.recognized++, h.recognized % 2 ? "Hello, I would like a castle" : "for Sunday."),
  runLater: () => undefined,
}));
const removed: string[] = [];
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => ({ recordings: (sid: string) => ({ remove: async () => void removed.push(sid) }) }) }));

import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { callTranscriptionOn, removeOldCallRecordings, transcribeCallRecording } from "@/lib/call-recording";

const set = (k: string, v: unknown) => saveSetting(k as never, v as never, null, "test");
const data = async (sid: string) => (await db.select().from(schema.callSessions).where(eq(schema.callSessions.callSid, sid)))[0].data as Record<string, unknown>;
const recordedCall = async (sid: string, startedAt = new Date()) =>
  db.insert(schema.callSessions).values({ callSid: sid, fromNumber: "+18455550199", startedAt, data: { recordingSid: `RE${sid}`, recordingUrl: `https://api.twilio.com/x/Recordings/RE${sid}` } as never });

describe("A24: call transcription", () => {
  it("Off to start, and only with call recording on", () => {
    expect(SETTING_DEFAULTS.callTranscriptionOn).toBe(false);
    expect(callTranscriptionOn(SETTING_DEFAULTS as never)).toBe(false);
    expect(callTranscriptionOn({ callTranscriptionOn: true, callRecording: false })).toBe(false);
    expect(callTranscriptionOn({ callTranscriptionOn: true, callRecording: true })).toBe(true);
  });

  it("Off: nothing is typed up", async () => {
    await recordedCall("CAt1");
    expect(await transcribeCallRecording("CAt1")).toBe("skipped");
    expect((await data("CAt1")).recordingText).toBeUndefined();
    expect(h.recognized).toBe(0);
  });

  it("On: the recording is typed up once (pieces joined) and kept on the call", async () => {
    await set("callRecording", true);
    await set("callTranscriptionOn", true);
    expect(await transcribeCallRecording("CAt1")).toBe("done");
    const d = await data("CAt1");
    expect(d.recordingText).toBe("Hello, I would like a castle for Sunday.");
    expect(d.recordingTextStatus).toBe("completed");
    expect(d.recordingSid).toBe("RECAt1"); // the recording itself is untouched
    expect(await transcribeCallRecording("CAt1")).toBe("skipped"); // a repeated callback never types it up twice
    expect(h.recognized).toBe(2);
  });

  it("a call with no recording is skipped", async () => {
    await db.insert(schema.callSessions).values({ callSid: "CAt2", fromNumber: "+18455550198" });
    expect(await transcribeCallRecording("CAt2")).toBe("skipped");
  });

  it("the typed words are removed together with the recording (keep days)", async () => {
    await recordedCall("CAt3", new Date("2026-01-01T12:00:00Z"));
    await transcribeCallRecording("CAt3");
    expect((await data("CAt3")).recordingText).toBeTruthy();
    await set("callRecordingKeepDays", "30");
    await removeOldCallRecordings(new Date("2026-03-01T12:00:00Z"));
    const d = await data("CAt3");
    expect(removed).toContain("RECAt3");
    expect(d.recordingText).toBeUndefined();
    expect(d.recordingTextStatus).toBeUndefined();
    expect(d.recordingRemovedAt).toBeTruthy();
  });

  it("the Call Log shows the typed-up words; the phone starts it after a finished call recording", () => {
    expect(readFileSync("src/app/admin/(app)/calls/page.tsx", "utf8")).toContain("data-call-transcript");
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).toContain("runLater(() => transcribeCallRecording(ctx.callSid))");
  });
});
