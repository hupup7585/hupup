import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Setup on the phone line (Abraham, Tue Dec 1, 2026, 4:38-4:44 PM ET). With an active Setup service, Box 34 becomes
   "To add setup for {price}, press 1. To add any special delivery instructions, press 2. To go back, press star. To skip,
   press pound." at the same price as the pay page (first item + each additional item, Outside KJ extra outside Kiryas
   Joel). Key 1 puts one Setup line on the order (as the pay page), then "To add any special delivery instructions, press
   1. To skip, press pound."; key 2 = the Box 34 recording steps. No Setup service: the old Box 34. Simulated calls. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAsetup", fromNumber: "+18455550160", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "carted", startedAt: new Date() },
}));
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

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAsetup", ...body }, callSid: "CAsetup", from: "+18455550160" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]).join(" ");

const KJ = "4 Garfield Road, Kiryas Joel, NY 10950";
const OUTSIDE = "12 Forest Road, Monroe, NY 10950";
// Abraham's corrections (Dec 1, 2026, 4:46 PM ET and correction 2): instructions = key 1, setup = key 2; after setup,
// Box 34 again without the setup option
const MENU = (price: string) => `To add any special delivery instructions, press 1. To add setup for ${price}, press 2. To go back, press star. To skip, press pound.`;
const AFTER = "To add any special delivery instructions, press 1. To go back, press star. To skip, press pound.";

let pid = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T21:00:00Z"));
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  pid = (await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 20000, quantity: 20, active: true }).returning())[0].id;
});
afterAll(() => vi.useRealTimers());

async function setupService(on: boolean) {
  await db.delete(schema.serviceCatalog);
  // Abraham, Dec 1, 2026: $90 for the first item, $35 for each additional, $15 more for the first item outside KJ
  if (on) await db.insert(schema.serviceCatalog).values({ name: "Setup", priceCents: 9000, additionalPriceCents: 3500, outsideKjExtraCents: 1500, taxable: true, active: true });
}

/** A held cart for one day with `qty` items, at this address (as after the address-saved line). */
async function cart(qty: number, address: string) {
  const [o] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: "2026-12-16", pickupDate: "2026-12-17", subtotalCents: 20000 * qty, holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: pid, qty, unitPriceCents: 20000 });
  h.session.data = { dayOrderIds: [o.id], address, town: address.includes("Kiryas") ? "Kiryas Joel" : "Monroe" };
  return o.id;
}
const setupLines = async (orderId: number) => (await db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, orderId))).filter((s) => s.name === "Setup");

beforeEach(async () => setupService(true));

describe("Box 34 with setup: the price said is the price put on the order", () => {
  const cases: [string, number, string, string, number][] = [
    ["Kiryas Joel, 1 item", 1, KJ, "90 dollars", 9000],
    ["Kiryas Joel, 2 items", 2, KJ, "125 dollars", 12500],
    ["outside Kiryas Joel, 1 item", 1, OUTSIDE, "105 dollars", 10500],
    ["outside Kiryas Joel, 2 items", 2, OUTSIDE, "140 dollars", 14000],
  ];
  for (const [name, qty, address, spoken, cents] of cases) {
    it(`${name}: "${spoken}"; key 2 adds one Setup line of the same amount, then Box 34 without setup`, async () => {
      const o = await cart(qty, address);
      const menu = await call("directions");
      expect(said(menu)).toBe(MENU(spoken));
      expect(menu).toContain("directions-choice?s=1");
      expect(redirect(await call("directions-choice", { Digits: "2" }, "s=1"))).toBe("directions-setup");
      const lines = await setupLines(o);
      expect(lines.map((l) => [l.amountCents, l.taxable])).toEqual([[cents, true]]);
      // Payments aa2bfcc4: the line and the history say the customer chose it on the phone
      expect(lines[0].note).toBe("Chosen by the customer on the phone");
      const hist = await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, o));
      expect(hist.some((x) => /by the customer on the phone/.test(x.reason ?? ""))).toBe(true);
      const [order] = await db.select().from(schema.orders).where(eq(schema.orders.id, o));
      expect(order.servicesCents).toBe(cents); // in the order's totals (taxed with the rentals, as the pay page)
      expect(order.deliveryAddress).toBe(address);
      // pressing 2 again (the caller came back with star) never adds a second Setup line
      await call("directions-choice", { Digits: "2" }, "s=1");
      expect(await setupLines(o)).toHaveLength(1);
    });
  }

  it("after setup: Box 34 again without setup; 1 = the Box 34 recording steps; pound = the next step; star = back as the first menu", async () => {
    await cart(1, KJ);
    const xml = await call("directions-setup");
    expect(said(xml)).toBe(AFTER);
    expect(redirect(await call("directions-setup-choice", { Digits: "1" }))).toBe("directions-record");
    expect(said(await call("directions-record"))).toContain(PROMPTS.box34_record.text);
    expect(redirect(await call("directions-setup-choice", { Digits: "#" }))).toBe("sms-consent");
    expect(redirect(await call("directions-setup-choice", { Digits: "*" }))).toBe("addr-readback");
  });

  it("the setup menu: key 1 = delivery instructions (no Setup line); star = back as today; pound = skip", async () => {
    const o = await cart(1, KJ);
    expect(redirect(await call("directions-choice", { Digits: "1" }, "s=1"))).toBe("directions-record");
    expect(redirect(await call("directions-choice", { Digits: "*" }, "s=1"))).toBe("addr-readback");
    expect(redirect(await call("directions-choice", { Digits: "#" }, "s=1"))).toBe("sms-consent");
    expect(await setupLines(o)).toHaveLength(0);
  });

  it("no active Setup service (or $0): the old Box 34, key 1 = delivery instructions", async () => {
    await setupService(false);
    const o = await cart(2, OUTSIDE);
    const menu = await call("directions");
    expect(said(menu)).toBe(PROMPTS.box34_menu.text);
    expect(menu).not.toContain("s=1");
    expect(redirect(await call("directions-choice", { Digits: "1" }))).toBe("directions-record");
    expect(await setupLines(o)).toHaveLength(0);
  });

  it("both new lines are Admin prompt slots with Abraham's exact words; the first is split around {price} for recordings", () => {
    expect(PROMPTS.box34_setup_menu.text).toBe(MENU("{price}"));
    expect((PROMPTS.box34_setup_menu as { vars?: string[] }).vars).toEqual(["price"]);
    expect((PROMPTS.box34_setup_menu as { pending?: boolean }).pending).toBeUndefined();
    expect(PROMPTS.box34_setup_added.text).toBe(AFTER);
    expect(`${PROMPTS.box34_setup_menu.text} ${AFTER}`).not.toMatch(/\b\w+'(s|t|re|ll|ve|d|m)\b/i); // no contractions
  });
});

/* Phone audit (Dec 1, 2026): the Setup line follows the cart. A caller who added setup, then went back and changed the
   cart (fewer items, or an earlier day that became the first day), kept a stale Setup line (the 2-item price for 1
   item) or got a second Setup line on the new first day. */
describe("Phone audit: the Setup line follows cart changes", () => {
  it("setup for 2 items, then one item removed: back at Box 34 the line is re-priced to the 1-item price", async () => {
    const o = await cart(2, KJ);
    await call("directions-choice", { Digits: "2" }, "s=1");
    expect((await setupLines(o)).map((l) => l.amountCents)).toEqual([12500]);
    await db.update(schema.orderItems).set({ qty: 1 }).where(eq(schema.orderItems.orderId, o)); // the cart changed
    const menu = await call("directions");
    expect(said(menu)).toBe(MENU("90 dollars"));
    expect((await setupLines(o)).map((l) => l.amountCents)).toEqual([9000]); // even if the caller now presses pound
  });
  it("setup on one day, then an earlier day added: pressing 2 again leaves one Setup line in the booking, on the first day", async () => {
    const later = await cart(1, KJ);
    await call("directions-choice", { Digits: "2" }, "s=1");
    const [e] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: "2026-12-15", pickupDate: "2026-12-16", subtotalCents: 20000, holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
    await db.insert(schema.orderItems).values({ orderId: e.id, productId: pid, qty: 1, unitPriceCents: 20000 });
    h.session.data = { ...h.session.data, dayOrderIds: [e.id, later] };
    await call("directions");
    await call("directions-choice", { Digits: "2" }, "s=1");
    expect([...(await setupLines(e.id)), ...(await setupLines(later))]).toHaveLength(1);
    expect(await setupLines(e.id)).toHaveLength(1);
  });
});
