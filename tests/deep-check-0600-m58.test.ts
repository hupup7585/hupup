import { describe, expect, it, vi } from "vitest";

/* Deep check 06:00 M58 (Nov 27, 2026): a held text whose run was cut off right after Twilio took it is never sent twice:
   the 15-minute recovery asks Twilio first. In-memory database, Twilio client faked. */
const h = vi.hoisted(() => ({ sentList: [] as { sid: string; body: string; status: string }[], created: 0, listFails: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({
    messages: Object.assign(() => ({}), {
      list: async () => {
        if (h.listFails) throw new Error("Twilio down");
        return h.sentList;
      },
      create: async () => (h.created++, { sid: `SMnew${h.created}`, status: "queued" }),
    }),
  }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { processHeldPromotions, STUCK_SENDING_MS } from "@/lib/sms";

const stuckRow = async (to: string, body: string) =>
  (await db.insert(schema.messages).values({ direction: "out", toNumber: to, contactPhone: to, body, kind: "system", event: "owner_alert", status: "sending", sendAfter: new Date(Date.now() - STUCK_SENDING_MS - 60_000) }).returning())[0];
const row = async (id: number) => (await db.select().from(schema.messages).where(eq(schema.messages.id, id)))[0];

describe("deep check 06:00 M58: held texts cut off after Twilio took them", () => {
  it("Twilio already has it: its id and status are saved, nothing is sent again", async () => {
    process.env.TWILIO_PHONE_NUMBER = "+18454157585";
    h.sentList = [{ sid: "SMfirst", body: "Owner alert one", status: "delivered" }];
    const m = await stuckRow("+18455550681", "Owner alert one");
    await processHeldPromotions(new Date()).catch(() => null);
    expect(await row(m.id)).toMatchObject({ twilioSid: "SMfirst", status: "delivered" });
    expect(h.created).toBe(0);
  });
  it("Twilio can't be asked: it stays waiting (never sent blind)", async () => {
    h.listFails = true;
    const m = await stuckRow("+18455550682", "Owner alert two");
    await processHeldPromotions(new Date()).catch(() => null);
    expect((await row(m.id)).status).toBe("sending");
    expect(h.created).toBe(0);
    h.listFails = false;
  });
  it("Twilio does not have it: held again and sent", async () => {
    h.sentList = [];
    const m = await stuckRow("+18455550683", "Owner alert three");
    await processHeldPromotions(new Date()).catch(() => null);
    expect((await row(m.id)).status).not.toBe("sending");
  });
});
