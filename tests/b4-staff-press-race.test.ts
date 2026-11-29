import { describe, expect, it, vi } from "vitest";

/* Deep check 18:00 B4 (M18 race), a simulated call on the real call record (no session mock): staff A takes the call
   (press 1) and staff B presses 2 a moment later or at the same moment; when the conversation ends the call ends, it
   never rings on or goes to voicemail. A press 2 with no one taking the call still moves on, as before. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { getSession } from "@/lib/ivr/session";

process.env.PUBLIC_BASE_URL = "https://hupup.example";
const FROM = "+18455550744";
let n = 0;
async function newCall() {
  const sid = `CAb4${++n}`;
  await db.insert(schema.callSessions).values({ callSid: sid, fromNumber: FROM, data: {} });
  return sid;
}
const leg = (parent: string, digit: string) => handleVoice({ action: "whisper-accept", query: new URLSearchParams("k=0"), body: { CallSid: `CAleg${Math.random()}`, ParentCallSid: parent, Digits: digit }, callSid: `CAleg${Math.random()}`, from: "+18455550001" });
const doneXml = async (sid: string) => String(await handleVoice({ action: "operator-done", query: new URLSearchParams("k=0&i=0"), body: { CallSid: sid, DialCallStatus: "completed" }, callSid: sid, from: FROM }));

describe("ring all: press 1 and press 2 from two staff phones (B4)", () => {
  it("A presses 1, then B presses 2 a moment later: after the talk the call ends", async () => {
    const sid = await newCall();
    await leg(sid, "1");
    await new Promise((r) => setTimeout(r, 5));
    await leg(sid, "2");
    const s = await getSession(sid);
    expect(s!.data.acceptedAt).toBeTypeOf("number");
    expect(s!.data.rejectedAt).toBeUndefined(); // the late press 2 is not written once someone took the call
    const xml = await doneXml(sid);
    expect(xml).toContain("<Hangup/>");
    expect(xml).not.toMatch(/<Dial|<Record|voicemail/);
  });
  it("A and B press at the same moment: the press 1 is never lost; the call ends after the talk", async () => {
    for (let k = 0; k < 5; k++) {
      const sid = await newCall();
      await Promise.all([leg(sid, "2"), leg(sid, "1"), leg(sid, "2")]);
      const s = await getSession(sid);
      expect(s!.data.acceptedAt, `run ${k}`).toBeTypeOf("number");
      expect(await doneXml(sid), `run ${k}`).toContain("<Hangup/>");
    }
  });
  it("only a press 2 (no one took it): the call moves on, as before (no hang-up)", async () => {
    const sid = await newCall();
    await leg(sid, "2");
    expect((await getSession(sid))!.data.rejectedAt).toBeTypeOf("number");
    const xml = await doneXml(sid);
    expect(xml).not.toBe("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response><Hangup/></Response>");
    const [row] = await db.select().from(schema.callSessions).where(eq(schema.callSessions.callSid, sid));
    expect(row.data.rejectedAt).toBeUndefined(); // used up
  });
});
