import { describe, expect, it, vi } from "vitest";

/* Audit Dec 3, 2026: a held email whose send was cut off is not lost, and one that fails every try is logged. */
const h = vi.hoisted(() => ({ fail: false, sent: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendEmail: async () => (h.fail ? { sent: false, error: "mail service down" } : (h.sent++, { sent: true })),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { HELD_CLAIM_STALE_MS, HELD_MAX_TRIES, sendHeldEmails } from "@/lib/held-emails";

const WEEKDAY = new Date("2026-12-08T15:00:00Z"); // Tuesday
const add = async (subject: string, claimedAt: Date | null = null) =>
  (await db.insert(schema.heldEmails).values({ toAddress: "c@example.com", subject, body: "b", holdKind: "receipt", sendAt: new Date(WEEKDAY.getTime() - 3_600_000), claimedAt }).returning())[0];

describe("held emails: cut-off sends and repeated failures", () => {
  it("a claim left by a cut-off run is taken again after 30 minutes, not before", async () => {
    const x = await add("Order #1 confirmed", new Date(WEEKDAY.getTime() - 10 * 60_000));
    expect((await sendHeldEmails(WEEKDAY)).sent).toBe(0); // 10 minutes: maybe still sending
    expect((await sendHeldEmails(new Date(WEEKDAY.getTime() + HELD_CLAIM_STALE_MS))).sent).toBe(1);
    const [row] = await db.select().from(schema.heldEmails).where(eq(schema.heldEmails.id, x.id));
    expect(row.sentAt).toBeInstanceOf(Date);
  });
  it("a taken-back claim whose email already went out is marked sent, not sent twice", async () => {
    const claimedAt = new Date(WEEKDAY.getTime() + 5 * HELD_CLAIM_STALE_MS);
    const x = await add("Order #3 confirmed", claimedAt);
    await db.insert(schema.inboxReplies).values({ emailId: null, toAddress: "c@example.com", subject: "Order #3 confirmed", body: "b", sent: true, createdAt: new Date(claimedAt.getTime() + 1000) });
    const before = h.sent;
    await sendHeldEmails(new Date(claimedAt.getTime() + HELD_CLAIM_STALE_MS + 60_000));
    expect(h.sent).toBe(before);
    const [row] = await db.select().from(schema.heldEmails).where(eq(schema.heldEmails.id, x.id));
    expect(row.sentAt?.getTime()).toBe(claimedAt.getTime());
  });
  it("after the last failed try it goes in the problems log, once", async () => {
    h.fail = true;
    const x = await add("Order #2 confirmed");
    for (let i = 0; i < HELD_MAX_TRIES + 2; i++) await sendHeldEmails(new Date(WEEKDAY.getTime() + 2 * HELD_CLAIM_STALE_MS + i * 60_000));
    const [row] = await db.select().from(schema.heldEmails).where(eq(schema.heldEmails.id, x.id));
    expect(row).toMatchObject({ tries: HELD_MAX_TRIES, sentAt: null, claimedAt: null, error: "mail service down" });
    const logged = (await db.select().from(schema.errorLog)).filter((r) => r.message.includes(`held email ${x.id} `));
    expect(logged).toHaveLength(1);
  });
});
