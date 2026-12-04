import { beforeAll, describe, expect, it, vi } from "vitest";

/* Admin deep audit (Dec 4, 2026): review requests (A-20). A text refused once (texting not active, opted out) is
   recorded and not tried again every 3 hours; a text held to send later counts as asked. */
const calls = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  sendSms: async (to: string) => (calls.push(to), to.endsWith("301") ? { sent: false, blocked: "quiet_hours" } : { sent: false, blocked: "not_active" }),
  sendEmail: async () => ({ sent: false }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { runReviewRequests } from "@/lib/review-requests";

const wed = new Date("2027-03-03T17:00:00Z");
const set = (k: string, v: unknown) => saveSetting(k as never, v as never, null);
beforeAll(async () => {
  for (const phone of ["+18455554301", "+18455554302"]) {
    const [c] = await db.insert(schema.customers).values({ name: phone, phone }).returning();
    await db.insert(schema.smsConsents).values({ customerId: c.id, phone, scope: "transactional", action: "opt_in", source: "keyword" });
    await db.insert(schema.orders).values({ status: "PICKED_UP", channel: "POS", customerId: c.id, eventDate: "2027-03-01", pickupDate: "2027-03-02", totalCents: 1, paidCents: 1 });
  }
  await set("reviewAskOn", true);
  await set("reviewWordsDraft", "Thank you! Please review us.");
  await set("reviewWordsApproved", true);
});

describe("Admin deep audit: review requests not retried after a refusal", () => {
  it("held counts as asked; refused is recorded once; the next run tries neither", async () => {
    expect((await runReviewRequests(wed)).sent).toBe(1);
    expect(calls).toHaveLength(2);
    expect(await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "review.not_sent"))).toHaveLength(1);
    await runReviewRequests(new Date("2027-03-03T20:00:00Z"));
    expect(calls).toHaveLength(2);
  });
});
