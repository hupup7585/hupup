import { beforeAll, describe, expect, it, vi } from "vitest";

/* ONE delivery charge per booking, not per day (Abraham, Nov 27, 2026, 1:06 AM). Since 10:13-10:30 AM ET the price is
   Abraham's flat delivery (tests/delivery-flat.test.ts has every combination); Box 49 plays after Box 34. */
const h = vi.hoisted(() => ({ kind: "local" as "local" | "area", session: { callSid: "CAdel", fromNumber: "+18455550414", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" } }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => (globalThis as { __ov?: object }).__ov ?? {} }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async () => (h.kind === "local" ? { ok: true, zone: "Kiryas Joel", feeCents: 1000, kind: "local" } : { ok: true, zone: "Monroe", feeCents: 1500, kind: "area" }),
}));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";

const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAdel", ...body }, callSid: "CAdel", from: "+18455550414" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

import { saveSetting } from "@/lib/settings";
/* PH-22 (Dec 2, 2026): an ocean balls only order (no delivery charge): the address saved words. Default today. */
let ocean = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await saveSetting("deliveryOceanAloneAsBalloon" as never, false as never); // P14 off: an order with no delivery charge
  const [c] = await db.insert(schema.categories).values({ name: "Ocean Balls", sortOrder: 4, active: true }).returning();
  ocean = (await db.insert(schema.products).values({ categoryId: c.id, name: "500 Ocean Balls", priceCents: 1500, quantity: 5, active: true }).returning())[0].id;
  const [o] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: "2027-04-11", pickupDate: "2027-04-11", subtotalCents: 1500, holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: ocean, qty: 1, unitPriceCents: 1500 });
  h.session.data = { dayOrderIds: [o.id], name: "Sara Klein", address: "12 Forest Rd, Monroe, NY 10950", town: "Monroe", phone: "+18455550414", termsAccepted: true };
});
const set = (v: string) => saveSetting("zeroDeliveryWords" as never, v as never);

describe("PH-22: no delivery charge", () => {
  it("today (default): since P14 (Dec 3, 2026) never 0 dollars: the price part is left out", async () => {
    (globalThis as { __ov?: object }).__ov = {};
    await set("today");
    expect(said(await call("addr-price"))).toBe("Thank you. Your delivery address has been saved.");
  });
  it("free: the address saved line until approved (never 0 dollars), then the free line", async () => {
    await set("free");
    expect(said(await call("addr-price"))).toBe("Thank you. Your delivery address has been saved.");
    (globalThis as { __ov?: object }).__ov = { addr_saved_free: { text: "Your delivery address has been saved, delivery to {town} is free.", approvedAt: new Date() } };
    expect(said(await call("addr-price"))).toBe("Your delivery address has been saved, delivery to Monroe New York is free.");
    (globalThis as { __ov?: object }).__ov = {};
  });
  it("skip: the approved address saved line, no price", async () => {
    await set("skip");
    const x = await call("addr-price");
    expect(said(x)).toBe("Thank you. Your delivery address has been saved.");
    expect(redirect(x)).toBe("directions");
    await set("today");
  });
});
