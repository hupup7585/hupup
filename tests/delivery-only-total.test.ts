import { beforeAll, describe, expect, it, vi } from "vitest";

/* (header from delivery-per-booking) ONE delivery charge per booking, not per day (Abraham, Nov 27, 2026, 1:06 AM). Since 10:13-10:30 AM ET the price is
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
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async () => (h.kind === "local" ? { ok: true, zone: "Kiryas Joel", feeCents: 1000, kind: "local" } : { ok: true, zone: "Monroe", feeCents: 1500, kind: "area" }),
}));

import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { bookingDeliveryCents, bookingItemCount } from "@/lib/delivery-rule";
import { quoteBooking } from "@/lib/order-pricing";
import { allSlots } from "@/lib/recording-slots";

const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAdel", ...body }, callSid: "CAdel", from: "+18455550414" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");


/* Abraham, Dec 3, 2026, 11:10 PM ET: the phone says only the one delivery charge for the caller's order, never how it
   was worked out (Admin "deliveryOnlyTotal", on). Key 7's delivery prices menu is not changed. */
import { PROMPTS } from "@/lib/ivr/prompts";
import { saveSetting, clearSettingsCache } from "@/lib/settings";

const ids: Record<string, number> = {};
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const cats: [string, string][] = [["Jumping Balloons", "Castle"], ["Laser Tag", "Laser Tag Set of 6"], ["Paddle Boats", "Paddle Boat"], ["Ocean Balls", "500 Ocean Balls"]];
  for (const [i, [cat, item]] of cats.entries()) {
    const [c] = await db.insert(schema.categories).values({ name: cat, sortOrder: i + 1, active: true }).returning();
    ids[item] = (await db.insert(schema.products).values({ categoryId: c.id, name: item, priceCents: 10000, quantity: 10, active: true }).returning())[0].id;
  }
});
async function cart(items: [string, number][]) {
  const [o] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: "2027-04-12", pickupDate: "2027-04-13", subtotalCents: 0, holdExpiresAt: new Date(Date.now() + 3_600_000) } as never).returning();
  await db.insert(schema.orderItems).values(items.map(([name, qty]) => ({ orderId: o.id, productId: ids[name], qty, unitPriceCents: 10000 })));
  h.session.data = { dayOrderIds: [o.id], name: "Sara Klein", address: "12 Forest Rd, Monroe, NY 10950", town: "Monroe", phone: "+18455550414", termsAccepted: true };
}
const ONE = /^Your delivery address has been saved, delivery to Monroe New York is [a-z0-9 -]+ dollars\.$/;

describe("delivery charge: say only the total", () => {
  it("bounce house and laser tag in Kiryas Joel: one amount only", async () => {
    h.kind = "local";
    await cart([["Castle", 1], ["Laser Tag Set of 6", 1]]);
    const s = said(await call("addr-price"));
    expect(s).toMatch(ONE);
    expect(s).not.toMatch(/first item|additional|second item|laser tag price|per boat/i);
  });
  it("3 paddle boats outside Kiryas Joel: one amount only (the per-item lines played before)", async () => {
    h.kind = "area";
    await cart([["Paddle Boat", 3]]);
    const s = said(await call("addr-price"));
    expect(s).toMatch(ONE);
    expect(s).not.toMatch(/first item|additional|each/i);
    await saveSetting("deliveryOnlyTotal", false); // the way it was: the per-item breakdown
    clearSettingsCache();
    expect(said(await call("addr-price"))).toMatch(/for the first item, and .+ for each additional item\.$/);
    await saveSetting("deliveryOnlyTotal", true);
    clearSettingsCache();
  });
  it("ocean balls only: the jumping balloon delivery charge (P14, Dec 3, 2026), never 0 dollars", async () => {
    h.kind = "local";
    await cart([["500 Ocean Balls", 1]]);
    expect(said(await call("addr-price"))).toBe("Your delivery address has been saved, delivery to Monroe New York is 10 dollars.");
  });
  it("key 7 delivery prices menu unchanged", () => {
    expect(PROMPTS.delivery_charges.text.startsWith("Delivery charges, one charge per order: Bounce houses: $10 in Kiryas Joel, $15 outside Kiryas Joel. Laser tag: $15 in Kiryas Joel")).toBe(true);
  });
});

/* P14 (Abraham, Dec 3, 2026, 9:27-9:29 PM) and P15 (8:35 PM, confirmed 9:30 PM ET), on the phone */
describe("P14 and P15 on the phone", () => {
  it("ocean balls only outside Kiryas Joel: 15 dollars spoken; with a balloon: the balloon delivery only", async () => {
    h.kind = "area";
    await cart([["500 Ocean Balls", 1]]);
    expect(said(await call("addr-price"))).toBe("Your delivery address has been saved, delivery to Monroe New York is 15 dollars.");
    h.kind = "local";
    await cart([["Castle", 1], ["500 Ocean Balls", 1]]);
    expect(said(await call("addr-price"))).toBe("Your delivery address has been saved, delivery to Monroe New York is 10 dollars.");
  });
  it("no delivery charge at all: the price part is left out, never 0 dollars", async () => {
    h.kind = "local";
    await saveSetting("deliveryOceanAloneAsBalloon" as never, false as never);
    clearSettingsCache();
    await cart([["500 Ocean Balls", 1]]);
    const s = said(await call("addr-price"));
    expect(s).not.toMatch(/0 dollars/);
    expect(s).toBe(PROMPTS.addr_saved.text);
    await saveSetting("deliveryOceanAloneAsBalloon" as never, true as never);
    clearSettingsCache();
  });
  it("key 7: the delivery charges with the current Admin price (balloon Kiryas Joel $12), then back to $10", async () => {
    await saveSetting("deliveryBounceKjCents" as never, "1200" as never);
    clearSettingsCache();
    const s = said(await call("hours"));
    expect(s).toContain("Bounce houses:");
    expect(s).toMatch(/12 dollars in Kiryas Joel/);
    await saveSetting("deliveryBounceKjCents" as never, "1000" as never);
    clearSettingsCache();
    expect(said(await call("hours"))).toMatch(/10 dollars in Kiryas Joel/);
  });
});
