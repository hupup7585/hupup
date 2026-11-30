import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 11:58 AM ET, B7: an email held over Shabbos (an invoice sent on Shabbos, V28; the "paid after
   the cut-off" email) waits in inbox_drafts.send_at on the held-texts timer. A held-texts run during Shabbos with no
   held text deleted the timer, so the email went out up to 3 hours after Shabbos. The timer now stays. */
const h = vi.hoisted(() => ({ armed: [] as (Date | null)[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/wake-flags", () => ({ armWake: async (_k: string, at: Date | null) => void h.armed.push(at), wakeDue: async () => true, wakeAt: async () => null }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { processHeldPromotions } from "@/lib/sms";
import { bookingLock } from "@/lib/jewish-calendar";

describe("deep check 11:58 B7", () => {
  it("a held-texts run during Shabbos keeps the timer at the end of Shabbos while a held email waits", async () => {
    const shabbos = new Date("2026-12-05T17:00:00Z"); // Saturday noon ET
    const end = bookingLock(shabbos).opensAt!;
    const [row] = await db.insert(schema.inboxDrafts).values({ toAddress: "school@example.com", subject: "Invoice", body: "x", sendAt: end }).returning();
    await processHeldPromotions(shabbos);
    expect(h.armed.at(-1)?.getTime()).toBe(end.getTime());
    // sent: nothing waits, the timer is cleared as before
    await db.update(schema.inboxDrafts).set({ sentReplyId: 1 }).where(eq(schema.inboxDrafts.id, row.id));
    await processHeldPromotions(shabbos);
    expect(h.armed.at(-1)).toBeNull();
  });
});
