import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * P23 (Hark for Abraham, Dec 4, 2026): main menu key 5 says the caller's nearest upcoming order (Admin "Key 5 order
 * info", Off). Simulated calls: paid, balance due, no order, hidden number, keys 1, 2, star, a wrong key, no key, the
 * switch off (line 6 rings as today) and a draft order line (line 6 rings).
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAp23", fromNumber: "+18455550123", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  approved: true,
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
  // the order lines as if Abraham approved them (they stay drafts in the code until he does)
  loadPromptOverrides: async () =>
    h.approved ? { key5_order_paid: { text: null, audioUrl: null, approvedAt: new Date() }, key5_order_balance: { text: null, audioUrl: null, approvedAt: new Date() } } : {},
}));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { clearSettingsCache, saveSetting } from "@/lib/settings";

const call = (action: string, body: Record<string, string> = {}, query = "", from = h.session.fromNumber) =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: h.session.callSid, ...body }, callSid: h.session.callSid, from });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));
const OPTIONS = "To hear your order information again, press 1. To speak with a customer service representative about your order, press 2. To return to the main menu, press star.";
const PAID = "Welcome back! Your upcoming order for 1 Castle and 2 Paddle Boats is fully paid. It will be delivered on Sunday, June sixth, and picked up on Monday, June seventh in the morning. Please make sure it is ready outside on time. Thank you for choosing Hup Up Attractions!";

let castle = 0;
let boat = 0;
async function customer(phone: string) {
  const [c] = await db.insert(schema.customers).values({ name: "Test Caller", phone } as never).returning();
  return c.id as number;
}
async function order(customerId: number, eventDate: string, pickupDate: string, status: string, totalCents: number, paidCents: number, lines: [number, number][]) {
  const [o] = await db.insert(schema.orders).values({ status, channel: "PHONE", eventDate, pickupDate, subtotalCents: totalCents, totalCents, paidCents, customerId } as never).returning();
  for (const [productId, qty] of lines) await db.insert(schema.orderItems).values({ orderId: o.id, productId, qty, unitPriceCents: 10000 } as never);
  return o.id as number;
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  const [cat] = await db.insert(schema.categories).values({ name: "Rentals", sortOrder: 1 } as never).returning();
  castle = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 20000, quantity: 5 } as never).returning())[0].id;
  boat = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Paddle Boat", priceCents: 10000, quantity: 5 } as never).returning())[0].id;
  // paid caller: two upcoming orders (the nearest is said), a cancelled one nearer still (never said)
  const paid = await customer("+18455550123");
  await order(paid, "2027-06-20", "2027-06-21", "CONFIRMED", 20000, 20000, [[castle, 1]]);
  await order(paid, "2027-06-06", "2027-06-07", "CONFIRMED", 40000, 40000, [[castle, 1], [boat, 2]]);
  await order(paid, "2027-06-01", "2027-06-02", "CANCELLED", 20000, 0, [[castle, 1]]);
  // balance due caller
  const owes = await customer("+18455550124");
  await order(owes, "2027-06-06", "2027-06-07", "PENDING_PAYMENT", 40000, 10000, [[castle, 1]]);
  // a caller whose only order is in the past
  const past = await customer("+18455550125");
  await order(past, "2026-01-04", "2026-01-05", "PICKED_UP", 20000, 20000, [[castle, 1]]);
});
beforeEach(async () => {
  h.approved = true;
  h.session.fromNumber = "+18455550123";
  h.session.data = {};
  await saveSetting("key5OrderInfo", true);
  clearSettingsCache();
});

describe("P23: main menu key 5 order info", () => {
  it("switch Off (the default): key 5 rings line 6 as today, even with an upcoming order", async () => {
    await saveSetting("key5OrderInfo", false);
    clearSettingsCache();
    expect(redirect(await call("menu-choice", { Digits: "5" }))).toBe("ring?k=6");
  });
  it("paid order: the order line at once (nearest order, no menu before it), then the approved options", async () => {
    expect(redirect(await call("menu-choice", { Digits: "5" }))).toBe("key5-info");
    const xml = await call("key5-info");
    expect(said(xml)).toEqual([PAID, OPTIONS]);
    expect(xml).toContain("Chirp3-HD-Puck");
    expect(xml).not.toMatch(/Achird/);
    expect(xml).toMatch(/<Gather [^>]*action="[^"]*key5-choice/);
  });
  it("balance due: the approved balance line, the balance in dollars and cents", async () => {
    h.session.fromNumber = "+18455550124";
    expect(redirect(await call("menu-choice", { Digits: "5" }, "", "+18455550124"))).toBe("key5-info");
    const lines = said(await call("key5-info", {}, "", "+18455550124"));
    expect(lines).toEqual(["Welcome back! Your upcoming order for 1 Castle has a balance of 300 dollars still due. It will be delivered on Sunday, June sixth, and picked up on Monday, June seventh in the morning. Please make sure it is ready outside on time. Thank you for choosing Hup Up Attractions!", OPTIONS]);
    expect(lines.join(" ")).not.toMatch(/fully paid/i);
  });
  it("no upcoming order: line 6 rings as today", async () => {
    h.session.fromNumber = "+18455550125";
    expect(redirect(await call("menu-choice", { Digits: "5" }, "", "+18455550125"))).toBe("ring?k=6");
    h.session.fromNumber = "+18455550199"; // not a customer at all
    expect(redirect(await call("menu-choice", { Digits: "5" }, "", "+18455550199"))).toBe("ring?k=6");
  });
  it("hidden caller ID: line 6 rings as today", async () => {
    for (const hidden of ["+266696687", "anonymous", ""]) {
      h.session.fromNumber = hidden;
      expect(redirect(await call("menu-choice", { Digits: "5" }, "", hidden)), hidden).toBe("ring?k=6");
    }
  });
  it("the order lines are approved (no draft); on by default once its tests passed (Abraham's Dec 3 rule)", async () => {
    h.approved = false; // no Admin approval needed: the words are approved in the code
    expect((PROMPTS.key5_order_paid as { pending?: boolean }).pending).toBeUndefined();
    expect((PROMPTS.key5_order_balance as { pending?: boolean }).pending).toBeUndefined();
    expect(redirect(await call("menu-choice", { Digits: "5" }))).toBe("key5-info");
    const { SETTING_DEFAULTS } = await import("@/lib/settings");
    expect((SETTING_DEFAULTS as Record<string, unknown>).key5OrderInfo).toBe(true);
  });
  it("three items: 'and' before the last item only", async () => {
    const three = await customer("+18455550126");
    await order(three, "2027-06-06", "2027-06-07", "CONFIRMED", 60000, 60000, [[castle, 1], [boat, 2], [castle, 1]]);
    h.session.fromNumber = "+18455550126";
    expect(said(await call("key5-info", {}, "", "+18455550126"))[0]).toContain("for 2 Castles and 2 Paddle Boats is fully paid");
  });
  it("the slots: oi_a to oi_f, exact words", () => {
    expect([PROMPTS.oi_a.text, PROMPTS.oi_b.text, PROMPTS.oi_c.text, PROMPTS.oi_d.text, PROMPTS.oi_e.text, PROMPTS.oi_f.text]).toEqual([
      "Welcome back! Your upcoming order for", "is fully paid. It will be delivered on", "has a balance of", "still due. It will be delivered on", "and picked up on",
      "in the morning. Please make sure it is ready outside on time. Thank you for choosing Hup Up Attractions!",
    ]);
  });
  it("key 1: the order line again, then the options", async () => {
    expect(redirect(await call("key5-choice", { Digits: "1" }))).toBe("key5-info");
    expect(said(await call("key5-info"))).toEqual([PAID, OPTIONS]);
  });
  it("key 2: rings line 4 Customer Service, as main menu key 3", async () => {
    expect(redirect(await call("key5-choice", { Digits: "2" }))).toBe("ring?k=4");
    expect(redirect(await call("menu-choice", { Digits: "3" }))).toBe("ring?k=4");
  });
  it("star: the main menu without the greeting", async () => {
    expect(redirect(await call("key5-choice", { Digits: "*" }))).toBe("menu");
    expect(said(await call("menu")).join(" ")).not.toContain(PROMPTS.greeting.text);
  });
  it("a wrong key: not_valid, then the options again", async () => {
    for (const k of ["7", "#", "0"]) {
      const xml = await call("key5-choice", { Digits: k });
      expect(said(xml)).toEqual([PROMPTS.not_valid.text]);
      expect(redirect(xml)).toBe("key5-options");
    }
    expect(said(await call("key5-options"))).toEqual([OPTIONS]);
  });
  it("no key: the options again; the call ends after 3 plays and 20 seconds with no_input_final", async () => {
    const first = redirect(await call("key5-options"))!;
    expect(first).toMatch(/^no-key\?to=key5-options&np=1&t0=\d+$/);
    expect(redirect(await call("no-key", {}, first.split("?")[1]))).toMatch(/^key5-options\?np=1&t0=\d+$/);
    const early = await call("no-key", {}, `to=key5-options&np=3&t0=${Date.now() - 5_000}`);
    expect(redirect(early)).toMatch(/^key5-options/);
    const end = await call("no-key", {}, `to=key5-options&np=3&t0=${Date.now() - 21_000}`);
    // the same ending as the main menu (no_input_final, said with its closing pieces), then the call ends
    const menuEnd = await call("no-key", {}, `to=menu&np=3&t0=${Date.now() - 21_000}`);
    expect(said(end)).toEqual(said(menuEnd));
    expect(said(end)[0]).toMatch(/^It sounds like we got disconnected/);
    expect(end).toContain("<Hangup/>");
  });
  it("words: no contractions, no pound key, no greeting change", () => {
    for (const k of ["key5_order_paid", "key5_order_balance", "key5_options"] as const) expect(PROMPTS[k].text).not.toMatch(/\w'\w/);
    expect(PROMPTS.key5_options.text).toBe(OPTIONS);
    expect(PROMPTS.key5_options.text).not.toMatch(/pound/);
    expect((PROMPTS.key5_options as { pending?: boolean }).pending).toBeUndefined();
  });
});
