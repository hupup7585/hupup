import { describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 2:58 PM, V28: an invoice email sent during Shabbes is kept and goes out right after
   Shabbes; nothing woke the jobs then (only the 3-hourly run sent it, up to 3 hours after Shabbes). Now it sets the
   held-texts wake for the end of Shabbes, and that wake also sends the scheduled emails that are due. */
const h = vi.hoisted(() => ({ armed: [] as (Date | null)[], scheduled: 0, emails: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/wake-flags", () => ({ armWake: async (_k: string, at: Date | null) => void h.armed.push(at), wakeDue: async (k: string) => k === "held-texts", wakeAt: async () => null }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => (h.emails++, { sent: true }) }));
vi.mock("@/lib/cron-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/cron-schedule")>()), dueNow: () => false }));
vi.mock("@/lib/inbox", async (orig) => ({ ...(await orig<typeof import("@/lib/inbox")>()), sendScheduledEmails: async () => (h.scheduled++, { sent: 0 }) }));

import { db, schema } from "@/lib/db";
import { sendOrderInvoice } from "@/lib/invoice-send";
import { bookingLock } from "@/lib/jewish-calendar";
import { getSettings, saveSetting } from "@/lib/settings";
import { GET } from "@/app/api/cron/frequent/route";

describe("V28 held invoice email wakes at the end of Shabbes", () => {
  it("Send invoice on Shabbes: kept, and the wake is set for the end of Shabbes", async () => {
    process.env.AUTH_SECRET ||= "test-secret-for-invoice-links-1234567890";
    await saveSetting("invoiceEmailOn", true);
    const [c] = await db.insert(schema.customers).values({ name: "Leah", phone: "+18455550128", email: "leah@example.com" }).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: c.id, eventDate: "2027-02-10", pickupDate: "2027-02-11", subtotalCents: 20000, totalCents: 20000, paidCents: 0 } as never).returning();
    const SHABBES = new Date("2027-01-23T17:00:00Z");
    const r = await sendOrderInvoice(o.id, null, SHABBES);
    expect(r.held).not.toBeNull();
    expect(h.emails).toBe(0);
    const end = bookingLock(SHABBES, (await getSettings()) as never).opensAt!;
    expect(h.armed.map((d) => d?.getTime())).toContain(end.getTime());
  });
  it("the held-texts wake also sends the scheduled emails that are due", async () => {
    process.env.CRON_SECRET = "cron-v28";
    const res = await GET(new Request("https://x/api/cron/frequent", { headers: { authorization: "Bearer cron-v28" } }));
    expect(res.status).toBe(200);
    expect(h.scheduled).toBe(1);
  });
});
