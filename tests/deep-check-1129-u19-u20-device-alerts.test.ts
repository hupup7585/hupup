import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 05:58: U19 (= 03:00 T27) a new-device alert held over Shabbes keeps its wake time at Shabbes
   end (the held-texts run with no held texts deleted it, so it waited up to 3 hours more); U20 a held alert that fails to
   send is kept for the next run, and the alerts after it still go out (all were cleared first and lost). */
let n = 0;
const row = () => ({ method: "password", alertPending: true, tokenHash: `tok-${++n}-${Math.random()}`, expiresAt: new Date(Date.now() + 3600_000) });
const h = vi.hoisted(() => ({ wakes: [] as (Date | null)[], emails: [] as string[], failOnce: true }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/wake-flags", async (orig) => ({ ...(await orig<typeof import("@/lib/wake-flags")>()), armWake: async (_k: string, at: Date | null) => void h.wakes.push(at) }));
vi.mock("@/lib/notify", () => ({ sendEmail: async (_to: string, subject: string) => (h.emails.push(subject), { sent: true }), sendSms: async () => ({ sent: true }) }));
vi.mock("@/lib/voicemail", async (orig) => {
  const real = await orig<typeof import("@/lib/voicemail")>();
  return { ...real, alertDateTime: (d: Date) => { if (h.failOnce) { h.failOnce = false; throw new Error("boom"); } return real.alertDateTime(d); } };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { processHeldPromotions } from "@/lib/sms";
import { sendPendingDeviceAlerts } from "@/lib/known-devices";
import { bookingLock } from "@/lib/jewish-calendar";
import { getSettings } from "@/lib/settings";

process.env.ADMIN_EMAIL = "owner@example.com";

describe("held new-device alerts", () => {
  it("U19: Friday night with only a device alert waiting, the wake stays at Shabbes end", async () => {
    const fri = new Date("2026-12-05T03:00:00Z"); // Fri Dec 4, 10 PM ET
    const [s] = await db.insert(schema.signIns).values(row() as never).returning();
    void s;
    h.wakes = [];
    await processHeldPromotions(fri);
    const opensAt = bookingLock(fri, (await getSettings()) as never).opensAt!;
    expect(h.wakes[0]?.getTime()).toBe(opensAt.getTime());
  });
  it("U20: the first alert fails, it stays pending; the second still goes out", async () => {
    await db.update(schema.signIns).set({ alertPending: false });
    await db.insert(schema.signIns).values([row(), row()] as never);
    h.emails = [];
    const r = await sendPendingDeviceAlerts(new Date("2026-12-07T15:00:00Z")); // Monday
    expect(r.sent).toBe(1);
    expect(h.emails).toHaveLength(1);
    expect((await db.select().from(schema.signIns).where(eq(schema.signIns.alertPending, true)))).toHaveLength(1);
    expect((await sendPendingDeviceAlerts(new Date("2026-12-07T15:10:00Z"))).sent).toBe(1);
  });
});
