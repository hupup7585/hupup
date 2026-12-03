import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-4.2-8 (Website-First p.5, Dec 3, 2026): an order opened from a call shows nothing private until staff tick
   Identity Confirmed This Call. Switch identityCheckOn, Off by default (as today). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "secretary", name: "Office" }) }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`NEXT_REDIRECT ${to}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));

import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS, getSettings } from "@/lib/settings";
import { callFromLink, callerMatchesCustomer, identityGate } from "@/lib/identity-check";
import { confirmIdentityAction } from "@/app/admin/(app)/orders/[id]/identity-actions";

const CALL = "CA0123456789abcdef0123456789abcdef";
let orderId = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ name: "Sara Klein", phone: "+18455550188" }).returning();
  orderId = (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-06-15", pickupDate: "2027-06-16", customerId: c.id }).returning())[0].id;
  await db.insert(schema.callSessions).values({ callSid: CALL, fromNumber: "+18455550188", orderId });
});
const st = async () => (await getSettings()) as unknown as Record<string, unknown>;

describe("identity confirmed before private details (WF-4.2-8)", () => {
  it("Off (default): nothing changes, even from a call", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).identityCheckOn).toBe(false);
    expect(await identityGate(await st(), orderId, CALL)).toBeNull();
  });
  it("On: only links from a call are gated; the tick is saved once per call and order", async () => {
    await saveSetting("identityCheckOn" as never, true as never);
    try {
      expect(await identityGate(await st(), orderId, undefined)).toBeNull(); // opened any other way
      expect(callFromLink("bad value!")).toBeNull();
      expect(await identityGate(await st(), orderId, "bad value!")).toBeNull();
      expect(await identityGate(await st(), orderId, CALL)).toEqual({ call: CALL });
      expect(await callerMatchesCustomer(CALL, "(845) 555-0188")).toBe(true);
      expect(await callerMatchesCustomer(CALL, "+18455550199")).toBe(false);
      expect(await callerMatchesCustomer("CAunknown0000", "+18455550188")).toBeNull();
      const f = new FormData();
      f.set("orderId", String(orderId));
      f.set("call", CALL);
      await expect(confirmIdentityAction(f)).rejects.toThrow(`?call=${CALL}`);
      expect(await identityGate(await st(), orderId, CALL)).toBeNull();
      expect(await identityGate(await st(), orderId, "CA9999999999abcdef0123456789abcdef")).toEqual({ call: "CA9999999999abcdef0123456789abcdef" }); // a new call asks again
      const bad = new FormData();
      bad.set("orderId", "2147483648");
      bad.set("call", CALL);
      await expect(confirmIdentityAction(bad)).rejects.toThrow("NEXT_REDIRECT /admin/calls");
      // audit: a call that never happened is not recorded
      const fake = new FormData();
      fake.set("orderId", String(orderId));
      fake.set("call", "CA0000000000abcdef0123456789abcdef");
      await expect(confirmIdentityAction(fake)).rejects.toThrow(/NEXT_REDIRECT/);
      expect(await identityGate(await st(), orderId, "CA0000000000abcdef0123456789abcdef")).toEqual({ call: "CA0000000000abcdef0123456789abcdef" });
    } finally {
      await saveSetting("identityCheckOn" as never, false as never);
    }
  });
  it("audit: the tick is refused while the switch is off", async () => {
    const f = new FormData();
    f.set("orderId", String(orderId));
    f.set("call", CALL);
    const before = (await db.select().from(schema.auditLog)).filter((l) => l.action === "identity.confirmed").length;
    await expect(confirmIdentityAction(f)).rejects.toThrow(/NEXT_REDIRECT/);
    expect((await db.select().from(schema.auditLog)).filter((l) => l.action === "identity.confirmed").length).toBe(before);
  });
  it("the gate page shows no private details, and Calls links carry the call only while the switch is on", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    const gate = page.slice(page.indexOf("if (gate) {"), page.indexOf("data-identity-gate") + 2000);
    const view = gate.slice(gate.indexOf("return ("), gate.indexOf("</form>")); // what is shown (the caller check only compares)
    expect(view).not.toMatch(/customer\?\.(name|phone|email)|deliveryAddress|paidCents|notes/);
    expect(readFileSync("src/app/admin/(app)/calls/page.tsx", "utf8")).toContain("identityOn ? `${orderPath(c.order_id)}?call=");
  });
});
