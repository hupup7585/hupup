import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 05:58 U20: a held new-device alert that fails to send is kept for the next run, and the alerts
   after it still go out (all were cleared first and lost). (U19 = 03:00 T27: the 03:00 session's version is kept.) */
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
import { sendPendingDeviceAlerts } from "@/lib/known-devices";

process.env.ADMIN_EMAIL = "owner@example.com";

describe("held new-device alerts", () => {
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
