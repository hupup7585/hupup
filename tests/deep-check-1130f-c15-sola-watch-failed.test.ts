import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 15:00 C15: recording a sale the 5-minute Sola watch found failed (a database error comes back from
   confirmFromSola as "unavailable", never thrown), but the sweep reported no error, so the watch stored the sale as
   known and never woke for it again (the order stayed Payment pending until the 3-hourly sweep). */
const h = vi.hoisted(() => ({ fail: true }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/sola-confirm", async (orig) => {
  const real = await orig<typeof import("@/lib/sola-confirm")>();
  return { ...real, confirmFromSola: async (...a: Parameters<typeof real.confirmFromSola>) => (h.fail ? { result: "unavailable" as const, error: "database is busy" } : real.confirmFromSola(...a)) };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { invoiceFor } from "@/lib/sola";
import { solaWatch, type RefStore } from "@/lib/sola-watch";

const NOW = new Date("2026-11-30T16:28:00Z");
const ENV = { SOLA_API_KEY: "k" } as Record<string, string | undefined>;

describe("C15: a sale the watch could not record is tried again", () => {
  it("the reference list is not stored when recording failed", async () => {
    const [cu] = await db.insert(schema.customers).values({ name: "A B", phone: "+18455557201" }).returning();
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", customerId: cu.id, eventDate: "2026-12-06", pickupDate: "2026-12-07", subtotalCents: 12500, totalCents: 14597, paidCents: 0, createdAt: new Date("2026-11-30T16:20:00Z"), holdExpiresAt: new Date("2026-11-30T16:48:00Z") } as never).returning();
    const rows = [{ xRefNum: "11229320999", xAmount: "145.97", xEnteredDate: "2026-11-30 11:23:43", xInvoice: invoiceFor(o.id), xMaskedCardNumber: "4xxxxxxxxxxx2801", xCardType: "Visa", xResponseResult: "Approved", xCommand: "cc:sale" }];
    const fetcher = (async () => new Response(JSON.stringify({ xResult: "S", xReportData: rows }), { headers: { "Content-Type": "application/json" } })) as unknown as typeof fetch;
    let stored: string[] = [];
    const store: RefStore = { get: async () => stored, put: async (r) => void (stored = r) };
    const r = await solaWatch({ fetcher, env: ENV, now: NOW, store });
    expect(r.woke).toBe(true);
    expect(r.error).toBeTruthy();
    expect(stored).not.toContain("11229320999");
  });
});
