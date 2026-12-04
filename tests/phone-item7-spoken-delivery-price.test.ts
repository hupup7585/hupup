import { beforeAll, describe, expect, it, vi } from "vitest";

/* Phone item 7 (Hark for Abraham, Dec 1, 2026): "fix 10" of the Nov 27 03:00 deep check (the delivery price spoken
   after the address was not what was charged) was verified by reading the code only. These whole simulated calls
   check it end to end on today's flat delivery (Abraham, Nov 27, 2026, 10:13-10:30 AM ET): the price the caller hears
   when the address is saved = box 56's "for delivery" = the delivery fee saved on the booking = the delivery in the
   amount charged (the payment group's amount due, what Sola is asked for). Default Admin prices and a changed one. */
const h = vi.hoisted(() => ({ kind: "local" as "local" | "area", session: { callSid: "CAi7", fromNumber: "+18455550417", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" } }));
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

import { inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { getPaymentGroup } from "@/lib/orders";
import { spokenMoney } from "@/lib/money";
import { saveSetting } from "@/lib/settings";

const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAi7", ...body }, callSid: "CAi7", from: "+18455550417" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");

const P: Record<string, number> = {};
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const cat = async (name: string, sortOrder: number) => (await db.insert(schema.categories).values({ name, sortOrder, active: true }).returning())[0].id;
  const balloons = await cat("Jumping Balloons", 1);
  const laser = await cat("Laser Tag", 2);
  const boats = await cat("Paddle Boats", 3);
  const add = async (key: string, categoryId: number, name: string) => (P[key] = (await db.insert(schema.products).values({ categoryId, name, priceCents: 10000, quantity: 5, active: true }).returning())[0].id);
  await add("castle", balloons, "Castle");
  await add("castle2", balloons, "Castle Two");
  await add("laser", laser, "Laser Tag Set");
  await add("boat", boats, "Paddle Boat");
});

let day = 0;
/** A phone cart (one or more days), the address already read back and confirmed, as after box 34. */
async function cart(days: { qty: Record<string, number> }[]) {
  const ids: number[] = [];
  for (const d of days) {
    day++;
    const date = `2027-03-${String(day).padStart(2, "0")}`;
    const lines = Object.entries(d.qty);
    const sub = lines.reduce((n, [, q]) => n + q * 10000, 0);
    const [o] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: date, pickupDate: date, subtotalCents: sub, holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
    await db.insert(schema.orderItems).values(lines.map(([k, q]) => ({ orderId: o.id, productId: P[k], qty: q, unitPriceCents: 10000 })));
    ids.push(o.id);
  }
  h.session.data = { dayOrderIds: ids, name: "Sara Klein", address: "12 Forest Rd, Monroe, NY 10950", town: "Monroe", phone: "+18455550417", termsAccepted: true };
  return ids;
}

/** The whole check: the address-saved line, box 56, the saved booking and the amount charged agree. */
async function deliveryAgrees(days: { qty: Record<string, number> }[], expectCents: number, line: RegExp) {
  const ids = await cart(days);
  const heard = said(await call("addr-price"));
  expect(heard).toMatch(line);
  const fx = said(await call("finalize"));
  const rows = (await db.select().from(schema.orders).where(inArray(schema.orders.id, ids))).sort((a, b) => a.id - b.id);
  const saved = rows.reduce((n, r) => n + r.deliveryFeeCents, 0);
  expect(saved).toBe(expectCents); // one delivery charge for the whole booking
  expect(fx).toContain(`${spokenMoney(saved)} for delivery`); // box 56 says the same delivery
  // the amount charged (what Sola is asked for) carries exactly that delivery: subtotal + delivery + tax per day
  const group = await getPaymentGroup(ids[0]);
  expect(group).not.toBeNull();
  const total = rows.reduce((n, r) => n + (r.totalCents ?? 0), 0);
  expect(rows.every((r) => r.totalCents === r.subtotalCents + r.deliveryFeeCents + r.taxCents)).toBe(true);
  expect(group!.due).toBe(total);
  expect(fx).toContain(`Your total is ${spokenMoney(total)}`);
  return { heard, saved };
}

describe("phone item 7 (fix 10): the spoken delivery price is the one charged, whole simulated calls", () => {
  it("default prices, a bounce house in Kiryas Joel: hears 10 dollars, charged 10 dollars", async () => {
    h.kind = "local";
    const { heard } = await deliveryAgrees([{ qty: { castle: 1 } }], 1000, /delivery to Monroe New York is 10 dollars\.$/);
    expect(heard).toBe(`Your delivery address has been saved, delivery to Monroe New York is ${spokenMoney(1000)}.`);
  });

  it("default prices, two bounce houses outside Kiryas Joel on two days: one flat 15 dollars heard and charged once", async () => {
    h.kind = "area";
    await deliveryAgrees([{ qty: { castle: 1 } }, { qty: { castle2: 1 } }], 1500, /is 15 dollars\.$/);
  });

  it("default prices, a laser set outside Kiryas Joel: the laser price, 20 dollars", async () => {
    h.kind = "area";
    await deliveryAgrees([{ qty: { laser: 1 } }], 2000, /is 20 dollars\.$/);
  });

  it("default prices, two paddle boats in Kiryas Joel: the two-item line (10 + 5) and 15 dollars charged", async () => {
    // the per-item lines before "say only the total" (Abraham, Dec 3, 2026, 11:10 PM ET; its own test: delivery-only-total)
    await (await import("@/lib/settings")).saveSetting("deliveryOnlyTotal" as never, false as never);
    h.kind = "local";
    await deliveryAgrees([{ qty: { boat: 2 } }], 1500, /is 10 dollars for the first item, and 5 dollars for the second item\.$/);
  });

  it("the Owner changes Admin > Delivery settings (bounce house outside Kiryas Joel 22.50): heard and charged 22.50", async () => {
    await saveSetting("deliveryBounceOutCents" as never, "2250" as never);
    try {
      h.kind = "area";
      const { heard } = await deliveryAgrees([{ qty: { castle: 1 } }], 2250, /is 22 dollars and 50 cents\.$/);
      expect(heard).toContain(spokenMoney(2250));
    } finally {
      await saveSetting("deliveryBounceOutCents" as never, "1500" as never);
    }
  });
});
