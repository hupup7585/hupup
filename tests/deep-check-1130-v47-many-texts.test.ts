import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 2026 (check of the ~04:10 UTC batch, V47 follow-up): a held text cut off while being sent is looked
   up at Twilio before it is sent again. V47 dropped Twilio's "sent after" filter (so a text still queued is found) and
   reads only the newest 50 texts to the number. The Owner's phone gets many alerts: with more than 50 newer texts the one
   that already went out was not found and was sent a second time. Both lists are read now: the newest texts and the texts
   sent since the claim. */
const h = vi.hoisted(() => ({ created: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({
    messages: Object.assign(() => ({}), {
      list: async (q: { dateSentAfter?: Date; limit?: number }) => {
        const now = Date.now();
        const others = Array.from({ length: 50 }, (_, i) => ({ sid: `SMother${i}`, body: `Other alert ${i}`, status: "delivered", dateCreated: new Date(now - i * 1000), dateSent: new Date(now - i * 1000) }));
        const mine = { sid: "SMmine", body: "Owner alert held", status: "delivered", dateCreated: new Date(now - 30 * 60_000), dateSent: new Date(now - 30 * 60_000) };
        // newest first, like Twilio: 50 newer alerts come before the one that went out
        const all = [...others, mine].filter((m) => !q.dateSentAfter || m.dateSent >= q.dateSentAfter);
        return all.slice(0, q.limit ?? 50);
      },
      create: async () => (h.created++, { sid: `SMnew${h.created}`, status: "queued" }),
    }),
  }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { processHeldPromotions, STUCK_SENDING_MS } from "@/lib/sms";

describe("V47 follow-up: a text that went out is found among many newer texts", () => {
  it("50 newer texts to the Owner's phone: the cut-off text is found, never sent again", async () => {
    process.env.TWILIO_PHONE_NUMBER = "+18454157585";
    const to = "+18455550751";
    const [m] = await db
      .insert(schema.messages)
      .values({ direction: "out", toNumber: to, contactPhone: to, body: "Owner alert held", kind: "system", event: "owner_alert", status: "sending", sendAfter: new Date(Date.now() - 31 * 60_000 - STUCK_SENDING_MS) })
      .returning();
    await processHeldPromotions(new Date()).catch(() => null);
    const [after] = await db.select().from(schema.messages).where(eq(schema.messages.id, m.id));
    expect(after.twilioSid).toBe("SMmine");
    expect(h.created).toBe(0);
  });
});
