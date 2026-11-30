import { describe, expect, it, vi } from "vitest";
vi.setConfig({ testTimeout: 30_000 });

vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/r2", () => ({ r2Ready: () => false, r2Put: async () => undefined, r2Delete: async () => undefined, r2Get: async () => new Response(null, { status: 404 }) }));
vi.mock("@/lib/voicemail", async (orig) => ({ ...(await orig<typeof import("@/lib/voicemail")>()), mainBox: async () => ({ notifySms: ["+18455550999"], notifyEmail: [] }) }));

/* Deep check Nov 29, 2026 14:58 V42 (rest of V32): an address-problem text that waited over Shabbes was sent by the job's
   second loop with no claim, so two runs at the same moment right after Shabbes texted the Owner twice. Now each run
   claims the waiting texts first; a claim left by a run that stopped is free again after 10 minutes. */
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { runAddressChecks } from "@/lib/address-checks";

const T0 = new Date("2026-11-17T15:00:00Z"); // a Tuesday, 10 AM in New York
const at = (min: number) => new Date(T0.getTime() + min * 60_000);
const sent: string[] = [];
const send = async (_to: string, body: string) => (sent.push(body), { sent: true });

describe("V42 held address-problem texts under overlapping runs", () => {
  it("two runs at once: the waiting text goes out once; a stale claim (11 minutes) is sent by the next run", async () => {
    const [c] = await db.insert(schema.customers).values({ name: "Rivky", phone: "+18455550142" }).returning();
    const mk = async (claimAt?: string) => {
      const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", customerId: c.id, eventDate: "2026-11-20", pickupDate: "2026-11-21", deliveryAddress: "12 Unknown Lane, Kiryas Joel, NY 10950" }).returning();
      await db.insert(schema.addressChecks).values({ orderId: o.id, address: "12 Unknown Lane, Kiryas Joel, NY 10950", status: "problem", nextAt: at(600), alerts: [{ key: "problem", text: `Address problem ${o.id}`, sentAt: null, ...(claimAt ? { claimAt } : {}) }] } as never);
      return o.id;
    };
    const a = await mk();
    await Promise.all([runAddressChecks({ now: at(1), send }), runAddressChecks({ now: at(1), send })]);
    expect(sent.filter((t) => t === `Address problem ${a}`)).toHaveLength(1);
    const [row] = await db.select().from(schema.addressChecks).where(eq(schema.addressChecks.orderId, a));
    expect(row.alerts[0].sentAt).not.toBeNull();
    // a run that claimed a text and stopped before sending: free again after 10 minutes
    const b = await mk(at(-11).toISOString());
    await runAddressChecks({ now: at(1), send });
    expect(sent.filter((t) => t === `Address problem ${b}`)).toHaveLength(1);
  });
});
