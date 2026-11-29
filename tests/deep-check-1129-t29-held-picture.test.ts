import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 05:58 (03:00 list T29): a held picture text whose picture Twilio refuses goes out as the same
   words without the picture (as a text sent straight away does); the failed picture try stays on record. */
const h = vi.hoisted(() => ({ created: [] as { mediaUrl?: string[]; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({
    messages: Object.assign(() => ({}), {
      list: async () => [],
      create: async (p: { mediaUrl?: string[]; body: string }) => {
        h.created.push(p);
        if (p.mediaUrl?.length) throw Object.assign(new Error("media refused"), { code: 11200 });
        return { sid: `SMplain${h.created.length}`, status: "queued" };
      },
    }),
  }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { processHeldPromotions } from "@/lib/sms";

describe("T29: held picture text", () => {
  it("staff alert with a picture, held over Shabbes: sent without the picture after Twilio refuses it", async () => {
    process.env.TWILIO_PHONE_NUMBER = "+18454157585";
    const to = "+18455550691";
    const now = new Date("2026-12-07T15:00:00Z"); // a Monday
    await db.insert(schema.messages).values({ direction: "out", toNumber: to, contactPhone: to, body: "Delivery photo", mediaUrls: ["https://example.com/p.jpg"], kind: "system", event: "owner_alert", status: "held", sendAfter: new Date(now.getTime() - 60_000) });
    await processHeldPromotions(now).catch(() => null);
    expect(h.created).toHaveLength(2);
    expect(h.created[1].mediaUrl).toBeUndefined();
    const rows = await db.select().from(schema.messages).where(eq(schema.messages.contactPhone, to));
    expect(rows.some((r) => r.status === "failed")).toBe(true);
    expect(rows.some((r) => r.twilioSid === "SMplain2")).toBe(true);
  });
});
