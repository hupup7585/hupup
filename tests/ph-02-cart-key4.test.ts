import { beforeAll, describe, expect, it, vi } from "vitest";

/* Abraham, Nov 19 (10:25 PM) and Nov 22, 2026: the new cart, remove an item (box 29b), item removed (box 29a), start over. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAph02", fromNumber: "+18455550122", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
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
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => (globalThis as { __ov?: object }).__ov ?? {} }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true })); // each line follows the test's open/closed (Hours page, Nov 25, 2026)
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: h.session.callSid, ...body }, callSid: h.session.callSid, from: "+18455550122" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));

const D1 = "2026-12-22";
const D2 = "2026-12-23";
let castle = 0;
let boat = 0;
let cat = 0;

async function hold(eventDate: string, lines: [number, number][]) {
  const [o] = await db.insert(schema.orders).values({ eventDate, pickupDate: eventDate, status: "HOLD", channel: "phone", subtotalCents: 0, holdExpiresAt: new Date(Date.now() + 3_600_000) } as never).returning();
  for (const [productId, qty] of lines) await db.insert(schema.orderItems).values({ orderId: o.id, productId, qty, unitPriceCents: 10000 } as never);
  const { refreshOrderTotals } = await import("@/lib/orders");
  await refreshOrderTotals(o.id);
  return o.id;
}
async function freshCart() {
  const a = await hold(D1, [[castle, 1], [boat, 2]]);
  const b = await hold(D2, [[castle, 1]]);
  h.session.orderId = null;
  h.session.data = { dayOrderIds: [a, b] };
  return [a, b];
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  const [c] = await db.insert(schema.categories).values({ name: "Water Rentals", spokenName: "Water Rentals", ivrDigit: 3, sortOrder: 3, active: true }).returning();
  cat = c.id;
  const [p1] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle Combo", priceCents: 10000, quantity: 5, active: true, sortOrder: 1 }).returning();
  const [p2] = await db.insert(schema.products).values({ categoryId: c.id, name: "paddle boat", priceCents: 10000, quantity: 5, active: true, sortOrder: 2 }).returning();
  castle = p1.id;
  boat = p2.id;
});

import { saveSetting } from "@/lib/settings";
import { beforeEach } from "vitest";

/* PH-02 (Dec 2, 2026): cart key 4, Admin "cartKey4Mode". Default "now" (today). */
const ov = (o: object) => ((globalThis as { __ov?: object }).__ov = o);
const ok = (text: string) => ({ text, approvedAt: new Date() });
const holds = async (ids: number[]) => (await db.select().from(schema.orders)).filter((o) => ids.includes(o.id)).map((o) => o.status);
const mode = (m: string) => saveSetting("cartKey4Mode" as never, m as never);

beforeEach(async () => {
  ov({});
  await mode("now");
});

describe("PH-02: cart key 4", () => {
  it("default: the warning and the cart cleared at once (today)", async () => {
    const ids = await freshCart();
    const r = await call("cart-choice", { Digits: "4" });
    expect(said(r)).toEqual(["This will remove every item from your cart.", "Your cart has been cleared. It is now empty. Let us start shopping."]);
    expect(redirect(r)).toBe("book");
    expect((await holds(ids)).every((s) => s !== "HOLD")).toBe(true);
  });
  it("confirm, while its line waits: still today's", async () => {
    await mode("confirm");
    await freshCart();
    expect(redirect(await call("cart-choice", { Digits: "4" }))).toBe("book");
  });
  it("confirm, approved: 1 clears; star, other key or no key keeps the cart and its holds", async () => {
    await mode("confirm");
    ov({ clear_cart_press1: ok("To clear your cart, press 1. To keep your cart, press star.") });
    const ids = await freshCart();
    expect(redirect(await call("cart-choice", { Digits: "4" }))).toBe("cart-clear");
    const q = await call("cart-clear");
    expect(said(q)).toEqual(["This will remove every item from your cart.", "To clear your cart, press 1. To keep your cart, press star."]);
    expect(q).toContain('timeout="3"');
    for (const d of ["*", "7", ""]) {
      const r = await call("cart-clear-choice", d ? { Digits: d } : {});
      expect(redirect(r)).toBe("cart");
      expect(said(r)).not.toContain("Your cart has been cleared. It is now empty. Let us start shopping.");
    }
    expect(await holds(ids)).toEqual(["HOLD", "HOLD"]);
    const r = await call("cart-clear-choice", { Digits: "1" });
    expect(said(r)).toEqual(["Your cart has been cleared. It is now empty. Let us start shopping."]);
    expect((await holds(ids)).every((s) => s !== "HOLD")).toBe(true);
  });
  it("confirm_timed: waits the Admin seconds", async () => {
    await mode("confirm_timed");
    await saveSetting("cartClearConfirmSeconds" as never, "7" as never);
    ov({ clear_cart_press1: ok("To clear your cart, press 1. To keep your cart, press star.") });
    await freshCart();
    expect(await call("cart-clear")).toContain('timeout="7"');
  });
  it("remove_list, approved: key 4 opens the remove list with remove every item last", async () => {
    await mode("remove_list");
    ov({ remove_all_option: ok("To remove every item, press {key}.") });
    const ids = await freshCart();
    expect(redirect(await call("cart-choice", { Digits: "4" }))).toBe("remove?ra=1");
    const list = said(await call("remove", {}, "ra=1"));
    expect(list).toContain("To remove every item, press 4.");
    const r = await call("remove-choice", { Digits: "4" }, "ra=1");
    expect(said(r)).toContain("Your cart has been cleared. It is now empty. Let us start shopping.");
    expect((await holds(ids)).every((s) => s !== "HOLD")).toBe(true);
  });
  it("remove list without key 4: no remove-all line, the extra key is not valid", async () => {
    await freshCart();
    expect(said(await call("remove"))).not.toContain("To remove every item, press 4.");
    expect(said(await call("remove-choice", { Digits: "4" }))).toContain("Sorry, that is not a valid selection.");
  });
});

/* P8 (Abraham, Dec 3, 2026, 9:02 PM ET): key 4 plays the recorded clear_cart_confirm first; 1 empties the cart. */
describe("P8: cart key 4 asks first (the starting value)", () => {
  it("the starting value is confirm_existing", async () => {
    const { SETTING_DEFAULTS } = await import("@/lib/settings");
    expect((SETTING_DEFAULTS as Record<string, unknown>).cartKey4Mode).toBe("confirm_existing");
  });
  it("key 4 then 1 empties the cart and goes on as today", async () => {
    await mode("confirm_existing");
    const ids = await freshCart();
    expect(redirect(await call("cart-choice", { Digits: "4" }))).toBe("cart-clear");
    const q = await call("cart-clear");
    expect(said(q)).toEqual(["This will remove every item from your cart."]); // the recorded slot only, no new words
    const r = await call("cart-clear-choice", { Digits: "1" });
    expect(said(r)).toEqual(["Your cart has been cleared. It is now empty. Let us start shopping."]);
    expect(redirect(r)).toBe("book");
    expect((await holds(ids)).every((s) => s !== "HOLD")).toBe(true);
  });
  for (const [what, body] of [["star", { Digits: "*" }], ["no input", {}], ["a wrong key", { Digits: "7" }]] as const) {
    it(`key 4 then ${what}: the cart stays and the cart menu plays again`, async () => {
      await mode("confirm_existing");
      const ids = await freshCart();
      await call("cart-choice", { Digits: "4" });
      const r = await call("cart-clear-choice", body as Record<string, string>);
      expect(redirect(r)).toBe("cart");
      expect(said(r)).not.toContain("Your cart has been cleared. It is now empty. Let us start shopping.");
      expect(await holds(ids)).toEqual(["HOLD", "HOLD"]);
    });
  }
});
