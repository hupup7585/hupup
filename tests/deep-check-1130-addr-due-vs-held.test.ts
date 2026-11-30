import { describe, expect, it, vi } from "vitest";
vi.setConfig({ testTimeout: 30_000 });
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/r2", () => ({ r2Ready: () => false, r2Put: async () => undefined, r2Delete: async () => undefined, r2Get: async () => new Response(null, { status: 404 }) }));
vi.mock("@/lib/voicemail", async (orig) => ({ ...(await orig<typeof import("@/lib/voicemail")>()), mainBox: async () => ({ notifySms: ["+18455550999"], notifyEmail: [] }) }));
import { db, schema } from "@/lib/db";
import { runAddressChecks } from "@/lib/address-checks";

const T0 = new Date("2026-11-17T15:00:00Z");
const at = (min: number) => new Date(T0.getTime() + min * 60_000);
const sent: string[] = [];
const send = async (_to: string, body: string) => (sent.push(body), { sent: true });
// map services slow and failing: the due run is still inside checkOne when the other run reaches the held-texts loop
const fetcher = (async () => { await new Promise((r) => setTimeout(r, 300)); throw new Error("timeout"); }) as unknown as typeof fetch;

describe("Deep check Nov 30 W (V42 rest): V42 gap: a DUE row's waiting text (checkOne) vs the other run's held-texts loop", () => {
  it("two overlapping runs right after Shabbes: the held Owner text goes out once", async () => {
    const [c] = await db.insert(schema.customers).values({ name: "R", phone: "+18455550143" }).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", customerId: c.id, eventDate: "2026-11-20", pickupDate: "2026-11-21", deliveryAddress: "12 Unknown Lane, Kiryas Joel, NY 10950" }).returning();
    await db.insert(schema.addressChecks).values({ orderId: o.id, address: o.deliveryAddress!, status: "problem", nextAt: at(-1), alerts: [{ key: "not_exist", text: `Address problem ${o.id}`, sentAt: null }] } as never);
    await Promise.all([runAddressChecks({ now: at(1), send, fetcher }), runAddressChecks({ now: at(1), send, fetcher })]);
    expect(sent.filter((t) => t === `Address problem ${o.id}`)).toHaveLength(1);
  });
});
