import { describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 3:00 AM, T27: a new-device sign-in alert held over Shabbes sets the held-texts timer for
   the end of Shabbes; a held-texts run during Shabbes with no held texts cleared that timer, so the alert waited for
   the next 3-hourly run (up to 3 hours after Shabbes). The timer now stays at the end of Shabbes while one waits. */
const h = vi.hoisted(() => ({ armed: [] as (Date | null)[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/wake-flags", () => ({ armWake: async (_k: string, at: Date | null) => void h.armed.push(at), wakeDue: async () => true, wakeAt: async () => null }));

import { db, schema } from "@/lib/db";
import { processHeldPromotions } from "@/lib/sms";
import { bookingLock } from "@/lib/jewish-calendar";

describe("deep check Nov 29 T27", () => {
  it("a held-texts run during Shabbes keeps the timer at the end of Shabbes while a device alert waits", async () => {
    const shabbes = new Date("2026-12-05T17:00:00Z"); // Saturday noon ET
    await db.insert(schema.signIns).values({ userId: null, method: "sms_code", tokenHash: "t27", expiresAt: new Date(shabbes.getTime() + 3600_000), alertPending: true } as never);
    await processHeldPromotions(shabbes);
    const end = bookingLock(shabbes).opensAt!;
    expect(h.armed.at(-1)?.getTime()).toBe(end.getTime());
  });
});
