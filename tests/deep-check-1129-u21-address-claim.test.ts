import { describe, expect, it, vi } from "vitest";
vi.setConfig({ testTimeout: 30_000 });

vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/r2", () => ({ r2Ready: () => false, r2Put: async () => undefined, r2Delete: async () => undefined, r2Get: async () => new Response(null, { status: 404 }) }));
vi.mock("@/lib/voicemail", async (orig) => ({ ...(await orig<typeof import("@/lib/voicemail")>()), mainBox: async () => ({ notifySms: ["+18455550999"], notifyEmail: [] }) }));

/* Deep check Nov 29, 2026 05:58 U21: two address re-check runs at the same moment check each due address once and send
   the Owner's text once (each due row is claimed first). */
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { noteAddressCheck, runAddressChecks } from "@/lib/address-checks";

const T0 = new Date("2026-11-17T15:00:00Z"); // a Tuesday, 10 AM in New York
const at = (min: number) => new Date(T0.getTime() + min * 60_000);
const sent: string[] = [];
const send = async (_to: string, body: string) => (sent.push(body), { sent: true });
const fail = (async () => { throw new Error("timeout"); }) as unknown as typeof fetch;

describe("U21: overlapping runs", () => {
  it("two runs at the 60-minute check: one Owner text, tries counted once", async () => {
    const [c] = await db.insert(schema.customers).values({ name: "Sara Klein", phone: "+18455550124" }).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", customerId: c.id, eventDate: "2026-11-20", pickupDate: "2026-11-21", deliveryAddress: "12 Unknown Lane, Kiryas Joel, NY 10950", deliveryZone: "Kiryas Joel", deliveryFeeCents: 1000 }).returning();
    await noteAddressCheck(o.id, T0);
    for (const m of [15, 30, 45]) await runAddressChecks({ fetcher: fail, now: at(m), send });
    expect(sent).toHaveLength(0);
    const r = await Promise.all([runAddressChecks({ fetcher: fail, now: at(60), send }), runAddressChecks({ fetcher: fail, now: at(60), send })]);
    void r;
    expect(sent).toHaveLength(1);
    const [row] = await db.select().from(schema.addressChecks).where(eq(schema.addressChecks.orderId, o.id));
    expect(row.tries).toBe(4);
  });
});
