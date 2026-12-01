import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 2026 21:00 E9 (voicemail): a staff member signed in with star 7 4 records a message for another
   box (send or reply) and hangs up at "To send it, press 1". The hang-up turned it into a sent message with the
   customer note "The customer hung up without confirming ..." and emailed that box. It is now dropped; a caller's
   own unconfirmed voicemail is still kept (no message is ever lost). */
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendSms: async () => ({ sent: true }),
  sendMessage: async () => ({ sent: true }),
  sendOrderText: async () => ({ texted: true }),
  sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { finalizeCallRecordings, mainBox } from "@/lib/voicemail";

beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const main = await mainBox();
  await db.update(schema.voicemailBoxes).set({ notifyEmail: ["office@example.com"], transcribe: false }).where(eq(schema.voicemailBoxes.id, main.id));
});

const row = async (callSid: string, sid: string, extra: Partial<typeof schema.voicemails.$inferInsert>) => {
  const main = await mainBox();
  const [v] = await db.insert(schema.voicemails).values({ boxId: main.id, callSid, recordingSid: sid, recordingUrl: `https://api.twilio.com/x/${sid}`, durationSec: 8, transcriptionStatus: "off", state: "reviewing", ...extra }).returning();
  return v.id;
};
const stateOf = async (id: number) => (await db.select().from(schema.voicemails).where(eq(schema.voicemails.id, id)))[0];

describe("E9 a staff message by phone is sent only with 1", () => {
  it("hung up before pressing 1: dropped, no email, not counted as a kept message", async () => {
    const main = await mainBox();
    h.emails.length = 0;
    const id = await row("CAstaff1", "REstaff1", { fromNumber: null, fromBoxId: main.id });
    expect(await finalizeCallRecordings("CAstaff1")).toBe(0);
    expect((await stateOf(id)).state).toBe("replaced");
    expect(h.emails).toHaveLength(0);
  });

  it("a caller's own voicemail, hung up before pressing 1, is still kept with the note", async () => {
    const id = await row("CAcust1", "REcust1", { fromNumber: "+18455550101" });
    expect(await finalizeCallRecordings("CAcust1")).toBe(1);
    const v = await stateOf(id);
    expect(v.state).toBe("submitted");
    expect(v.note).toMatch(/hung up without confirming/);
  });
});
