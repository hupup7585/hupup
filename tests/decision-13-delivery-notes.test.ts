import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Decision 13 (Nov 30, 2026, 10:44 PM ET, final), the Admin session's parts:
 *  2) every voicemail and every recorded delivery note: the staff email has the audio file ATTACHED (mp3), the link too;
 *  3) a recorded delivery note shows on its order page and on the delivery list (audio and the speech-to-text words);
 *  4) every order has an editable "Delivery info" field; each edit is logged (who, when, Eastern); the delivery person
 *     sees it on the delivery screen.
 * (Part 1, no missed-call alert for a delivery note, and saving its words from the phone, are the main session's.)
 */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string; attachments: { filename: string; content: string }[] }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendSms: async () => ({ sent: true }),
  sendMessage: async () => ({ sent: true }),
  sendOrderText: async () => ({ texted: true }),
  sendEmail: async (to: string, subject: string, text: string, attachments: { filename: string; content: string }[] = []) => (h.emails.push({ to, subject, text, attachments }), { sent: true }),
}));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { deliveryInstructionsBox, mainBox, recordingFinished, saveDeliveryInstructions } from "@/lib/voicemail";
import { DELIVERY_INFO_EXPLAIN, lastDeliveryInfoEdit, saveDeliveryInfo } from "@/lib/delivery-info";

const MP3 = Buffer.from("ID3-fake-mp3-bytes");
const realFetch = globalThis.fetch;
beforeAll(async () => {
  process.env.TWILIO_ACCOUNT_SID = "ACtest";
  process.env.TWILIO_AUTH_TOKEN = "token";
  process.env.AUTH_SECRET = "test-secret";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  globalThis.fetch = (async (u: string) => (String(u).startsWith("https://api.twilio.com/") ? new Response(MP3, { status: 200 }) : realFetch(u as never))) as typeof fetch;
  const main = await mainBox();
  await db.update(schema.voicemailBoxes).set({ notifyEmail: ["office@example.com"], transcribe: false }).where(eq(schema.voicemailBoxes.id, main.id));
});
afterAll(() => void (globalThis.fetch = realFetch));

async function order() {
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", deliveryAddress: "12 Forest Road, Monroe, NY 10950" }).returning();
  return o.id;
}

describe("decision 13: audio attached, notes on the order, Delivery info", () => {
  it("a recorded delivery note: saved on its order, and the staff email has the mp3 attached (and the link)", async () => {
    const id = await order();
    h.emails.length = 0;
    const box = await deliveryInstructionsBox();
    await db.update(schema.voicemailBoxes).set({ notifyEmail: ["office@example.com"] }).where(eq(schema.voicemailBoxes.id, box.id));
    await saveDeliveryInstructions({ orderId: id, callSid: "CAnote1", from: "+18455550101", recordingSid: "REnote1", recordingUrl: "https://api.twilio.com/2010-04-01/Accounts/ACtest/Recordings/REnote1", durationSec: 12, ready: false });
    expect(h.emails).toHaveLength(0); // the audio file is not ready yet
    await saveDeliveryInstructions({ orderId: id, callSid: "CAnote1", from: "+18455550101", recordingSid: "REnote1", recordingUrl: "https://api.twilio.com/2010-04-01/Accounts/ACtest/Recordings/REnote1", durationSec: 12, ready: true });
    expect(h.emails).toHaveLength(1);
    expect(h.emails[0].attachments).toHaveLength(1);
    expect(h.emails[0].attachments[0].filename).toMatch(/\.mp3$/);
    expect(Buffer.from(h.emails[0].attachments[0].content, "base64").equals(MP3)).toBe(true);
    expect(h.emails[0].text).toContain("The recording is attached as an MP3 file.");
    expect(h.emails[0].text).toMatch(/Play it here/); // the link stays too
    const [v] = await db.select().from(schema.voicemails).where(eq(schema.voicemails.recordingSid, "REnote1"));
    expect(v.orderId).toBe(id);
    // the same message again (Twilio retries): no second email
    await saveDeliveryInstructions({ orderId: id, callSid: "CAnote1", from: "+18455550101", recordingSid: "REnote1", recordingUrl: "https://api.twilio.com/2010-04-01/Accounts/ACtest/Recordings/REnote1", durationSec: 12, ready: true });
    expect(h.emails).toHaveLength(1);
  });

  it("a voicemail: the staff email has the mp3 attached", async () => {
    h.emails.length = 0;
    const main = await mainBox();
    await recordingFinished({ boxId: main.id, callSid: "CAvm1", from: "+18455550102", recordingSid: "REvm1", recordingUrl: "https://api.twilio.com/2010-04-01/Accounts/ACtest/Recordings/REvm1", durationSec: 20, transcribe: false, state: "submitted" });
    const { maybeNotify } = await import("@/lib/voicemail");
    const [v] = await db.select().from(schema.voicemails).where(eq(schema.voicemails.recordingSid, "REvm1"));
    await db.update(schema.voicemails).set({ ready: true }).where(eq(schema.voicemails.id, v.id));
    await maybeNotify(v.id);
    expect(h.emails.length).toBeGreaterThan(0);
    expect(h.emails.every((e) => e.attachments.length === 1 && e.attachments[0].filename.endsWith(".mp3"))).toBe(true);
  });

  it("Delivery info: saved, logged with who and when (Eastern), the last edit shown; no change logs nothing", async () => {
    const id = await order();
    expect(DELIVERY_INFO_EXPLAIN).toBe("Extra details for the delivery team, such as where to set up or who to call. Staff can add to this anytime.");
    expect((await saveDeliveryInfo(id, "Set up in the back yard. Call Yossi at the door.", { userId: null, name: "Secretary" })).ok).toBe(true);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(o.deliveryInfo).toBe("Set up in the back yard. Call Yossi at the door.");
    const logs = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.delivery_info"), eq(schema.auditLog.entityId, String(id))));
    expect(logs).toHaveLength(1);
    expect(logs[0].after).toMatchObject({ deliveryInfo: "Set up in the back yard. Call Yossi at the door.", by: "Secretary" });
    expect((logs[0].after as { at: string }).at).toMatch(/ ET$/);
    expect(await lastDeliveryInfoEdit(id)).toMatchObject({ by: "Secretary" });
    await saveDeliveryInfo(id, "Set up in the back yard. Call Yossi at the door.", { userId: null, name: "Secretary" });
    expect((await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.delivery_info"), eq(schema.auditLog.entityId, String(id))))).length).toBe(1);
    expect((await saveDeliveryInfo(id, "x".repeat(2001), { userId: null })).ok).toBe(false);
  });
});
