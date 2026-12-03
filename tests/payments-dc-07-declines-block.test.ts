import { describe, expect, it, vi } from "vitest";

/* Payments deep check (Dec 2, 2026) item 7: the declines-per-day limit, enforced only with the Owner's switch
   (phonePayDeclinesBlockOn, Off = today). Sola is simulated (nothing found = declined). In-memory database. */
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }), sendSms: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { checkPhonePayTry } from "@/lib/sola-phonepay";
import { isPhonePayBlocked } from "@/lib/phonepay-watch";

process.env.SOLA_API_KEY = "test";
process.env.ADMIN_EMAIL = "owner@example.com";
const fetcher = (async () => new Response(JSON.stringify({ xResult: "S", xReportData: [] }))) as unknown as typeof fetch;
let n = 0;
async function declinedTries(phone: string, count: number) {
  for (let i = 0; i < count; i++) {
    n++;
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-12-01", pickupDate: "2027-12-02", subtotalCents: 15000, totalCents: 15000, holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
    const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: o.id, callSid: `CAdc7${n}`, amountCents: 15000, startedAt: new Date(Date.now() - 60_000), endedAt: new Date(), tryNumber: 1, callerPhone: phone }).returning();
    expect((await checkPhonePayTry(o.id, a.id, 15000, { fetcher, waitMs: 0 })).result).toBe("none");
  }
}

describe("item 7: declines per day", () => {
  it("Off (the default, today): 6 declines from one number never block it", async () => {
    await declinedTries("+18455557001", 6);
    expect(await isPhonePayBlocked("+18455557001")).toBe(false);
  });

  it("On, limit 5: the 5th decline blocks the number (payment link offered next), the Owner is emailed once", async () => {
    await saveSetting("phonePayDeclinesBlockOn" as never, true as never);
    await declinedTries("+18455557002", 4);
    expect(await isPhonePayBlocked("+18455557002")).toBe(false);
    await declinedTries("+18455557002", 1);
    expect(await isPhonePayBlocked("+18455557002")).toBe(true);
    await declinedTries("+18455557002", 1);
    expect(h.emails.filter((s) => s.includes("card payment by phone blocked"))).toHaveLength(1);
    await saveSetting("phonePayDeclinesBlockOn" as never, false as never);
  });
});
