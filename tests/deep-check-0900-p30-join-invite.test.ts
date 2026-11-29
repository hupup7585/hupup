import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 27, 9:00 AM, P30 (JOIN invitation, switched off today): two runs of the daily job at the same moment
   (the Vercel daily run and the Cloudflare scheduler fire in the same hour) could both find a customer not invited yet
   and both text the invitation. Now each customer is claimed first and checked again inside the claim: one text. */
const sent: string[] = [];
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/sms", async (orig) => {
  const real = await orig<typeof import("@/lib/sms")>();
  return {
    ...real,
    hasTransactionalConsent: async () => true,
    sendMessage: async (m: { to: string; body: string; event?: string; customerId?: number }) => {
      sent.push(m.to);
      // the real sendMessage saves the text; the eligibility check reads it (slowly, as over the network)
      await new Promise((r) => setTimeout(r, 30));
      const { db, schema } = await import("@/lib/db");
      await db.insert(schema.messages).values({ direction: "outbound", channel: "sms", contactPhone: m.to, body: m.body, event: m.event, customerId: m.customerId, status: "sent" } as never);
      return { sent: true };
    },
  };
});

import { db, schema } from "@/lib/db";
import { sendJoinInvites } from "@/lib/join-invite";

describe("deep check 09:00 P30: the JOIN invitation goes out once, even with two runs at once", () => {
  it("two runs at the same moment: one text per customer", async () => {
    const [c] = await db.insert(schema.customers).values({ name: "Malky", phone: "+18455550301" }).returning();
    await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", customerId: c.id, eventDate: "2026-12-08", pickupDate: "2026-12-09" });
    const at = new Date("2026-12-01T17:00:00Z"); // a Tuesday noon in New York (promo hours)
    const [a, b] = await Promise.all([sendJoinInvites(at, true), sendJoinInvites(at, true)]);
    expect(sent.filter((p) => p === "+18455550301")).toHaveLength(1);
    expect(a.sent + b.sent).toBe(1);
    // the lock row is gone afterwards
    expect((await db.select().from(schema.appSettings)).filter((s) => s.key.startsWith("lock:join-invite"))).toEqual([]);
  });
  it("a later run: nothing more (already invited)", async () => {
    const r = await sendJoinInvites(new Date("2026-12-02T17:00:00Z"), true);
    expect(r.sent).toBe(0);
  });
});
