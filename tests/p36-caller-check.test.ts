import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * P36 (Abraham, Dec 3, 2026, 11:16 PM to 11:23 PM ET, final): the caller check before an existing order is heard (key 5).
 * Admin "callerIdCheck": none (today) or house. The check's lines are drafts: the tests approve test copies of them.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAp36", fromNumber: "+18455550361", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  idApproved: true,
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) =>
    Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({
  ...(await orig<typeof import("@/lib/ivr/prompts")>()),
  loadPromptOverrides: async () => ({
    key5_order_paid: { text: null, audioUrl: null, approvedAt: new Date() },
    key5_order_balance: { text: null, audioUrl: null, approvedAt: new Date() },
    ...(h.idApproved ? Object.fromEntries(["id_house_enter", "id_other_enter", "id_phone_needed", "id_not_found"].map((k) => [k, { text: null, audioUrl: null, approvedAt: new Date() }])) : {}),
  }),
}));

import { db, schema } from "@/lib/db";
import { handleVoice, houseOf } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";

const call = (action: string, body: Record<string, string> = {}, query = "", from = h.session.fromNumber) =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: h.session.callSid, ...body }, callSid: h.session.callSid, from });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");

const ids: Record<string, number> = {};
async function customer(phone: string) {
  const [c] = await db.insert(schema.customers).values({ name: "Test Caller", phone } as never).returning();
  return c.id as number;
}
async function order(name: string, customerId: number, address: string, product: number) {
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-06-06", pickupDate: "2027-06-07", subtotalCents: 20000, totalCents: 20000, paidCents: 20000, customerId, deliveryAddress: address } as never).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: product, qty: 1, unitPriceCents: 20000 } as never);
  ids[name] = o.id;
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  const [cat] = await db.insert(schema.categories).values({ name: "Rentals", sortOrder: 1 } as never).returning();
  const castle = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 20000, quantity: 9 } as never).returning())[0].id;
  await order("own", await customer("+18455550361"), "55 Forest Rd, Monroe, NY 10950", castle);
  await order("other", await customer("+18455550362"), "12 Satmar Dr, Monroe, NY 10950", castle);
  // two homes with house number 7
  await order("seven1", await customer("+18455550363"), "7 Garfield Rd, Monroe, NY 10950", castle);
  await order("seven2", await customer("+18455550364"), "7 Mountain Rd, Monroe, NY 10950", castle);
  // a hall order (house 10 Garfield Rd is a hall in the Directory)
  await db.insert(schema.directoryEntries).values({ lastName: "Bais Yosef Hall", firstName: "", house: "10", street: "Garfield Rd", town: "Monroe", zip: "10950" } as never);
  await order("hall", await customer("+18455550365"), "10 Garfield Rd, Monroe, NY 10950", castle);
  await saveSetting("key5OrderInfo" as never, true as never);
});
beforeEach(async () => {
  h.session.data = {};
  h.session.fromNumber = "+18455550361";
  h.idApproved = true;
  await saveSetting("callerIdCheck" as never, "house" as never);
});

describe("P36: the caller check before key 5 plays an order", () => {
  it("default none (today): key 5 plays the caller's order at once; the check's lines are drafts", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).callerIdCheck).toBe("none");
    for (const k of ["id_house_enter", "id_other_enter", "id_phone_needed", "id_not_found"] as const) expect(PROMPTS[k].pending).toBe(true);
    await saveSetting("callerIdCheck" as never, "none" as never);
    expect(redirect(await call("menu-choice", { Digits: "5" }))).toBe("key5-info");
    expect(said(await call("key5-info"))).toContain("Welcome back!");
  });
  it("house chosen but its words waiting: as today", async () => {
    h.idApproved = false;
    expect(said(await call("key5-info"))).toContain("Welcome back!");
  });
  it("the order's own phone: the house number first; right = the order; wrong twice = line 6", async () => {
    expect(redirect(await call("key5-info"))).toBe("id-house");
    expect(said(await call("id-house"))).toContain(PROMPTS.id_house_enter.text);
    expect(redirect(await call("id-house-got", { Digits: "55#" }))).toBe("key5-info");
    expect(said(await call("key5-info"))).toContain("Welcome back!");
    h.session.data = {};
    expect(redirect(await call("id-house-got", { Digits: "56" }))).toBe("id-house?t=1");
    const x = await call("id-house-got", { Digits: "56" }, "t=1");
    expect(said(x)).toContain(PROMPTS.id_not_found.text);
    expect(redirect(x)).toBe("ring?k=6");
  });
  it("another phone: key 5 asks for the order phone or the house number", async () => {
    h.session.fromNumber = "+18455559999";
    expect(redirect(await call("menu-choice", { Digits: "5" }))).toBe("key5-info");
    expect(redirect(await call("key5-info"))).toBe("id-other");
    expect(said(await call("id-other"))).toContain(PROMPTS.id_other_enter.text);
    expect(redirect(await call("id-other-got", { Digits: "8455550362#" }))).toBe("key5-info");
    expect(h.session.data.key5OrderId).toBe(ids.other);
    h.session.data = {};
    expect(redirect(await call("id-other-got", { Digits: "12#" }))).toBe("key5-info");
    expect(h.session.data.key5OrderId).toBe(ids.other);
  });
  it("a house number with two orders: the phone number instead", async () => {
    h.session.fromNumber = "+18455559999";
    expect(redirect(await call("id-other-got", { Digits: "7#" }))).toBe("id-other?ph=1&h=7");
    expect(said(await call("id-other", {}, "ph=1&h=7"))).toContain(PROMPTS.id_phone_needed.text);
    expect(redirect(await call("id-other-got", { Digits: "8455550364#" }, "ph=1&h=7"))).toBe("key5-info");
    expect(h.session.data.key5OrderId).toBe(ids.seven2);
  });
  it("a hall address never matches by house number; unknown = line 6", async () => {
    h.session.fromNumber = "+18455559999";
    const x = await call("id-other-got", { Digits: "10#" });
    expect(said(x)).toContain(PROMPTS.id_not_found.text);
    expect(redirect(x)).toBe("ring?k=6");
    expect(redirect(await call("id-other-got", { Digits: "999#" }))).toBe("ring?k=6");
  });
  it("star goes back to the main menu", async () => {
    expect(redirect(await call("id-house-got", { Digits: "*" }))).toBe("menu");
    expect(redirect(await call("id-other-got", { Digits: "*" }))).toBe("menu");
  });
  it("the house number of an address", () => {
    expect(houseOf("55 Forest Rd, Monroe")).toBe("55");
    expect(houseOf("12A Satmar Dr")).toBe("12a");
    expect(houseOf("Forest Rd")).toBeNull();
  });
});
