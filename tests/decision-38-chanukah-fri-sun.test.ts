import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Decision 38 (Abraham, Sun Nov 29, 2026, 3:18 PM ET): during Chanukah the phone does NOT offer the Friday to Sunday
 * (Shabbes) extension at all and does not ask. Only when the customer picks those dates themselves is it charged, as
 * 2 full days (a $165 item = $330), the same as the other Chanukah closed days; phone, website and staff booking price
 * it the same way. A regular week keeps its 1.5 offer. Example: Friday Dec 24, 2027, Shabbes Dec 25 in Chanukah.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { chanukahFriSun, closedDayOffer, friMutzeOffered, holidayWeek } from "@/lib/holiday-rentals";
import { bestOfferFor } from "@/lib/offers";

const shabbes = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay() === 6;
const S = {} as never; // the Admin defaults (per-day pricing on for Chanukah and Chol Hamoed)
const softHop = (qty = 1) => [{ id: 1, productId: 1, qty, unitPriceCents: 16500, category: "Jumping Balloons", name: "Soft Hop" }];
const none = async () => null;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-12-01T17:00:00Z")); // Wednesday noon, New York (Dec 24 and Jan 15 within 3 months)
  process.env.HUP_CALENDAR_NOW = "2027-12-01T17:00:00Z";
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

describe("decision 38: Chanukah, Friday to Sunday", () => {
  it("the calendar: Friday Dec 24, 2027 and Shabbes Dec 25 are in Chanukah", () => {
    expect(holidayWeek("2027-12-24")).toBe("chanukah");
    expect(holidayWeek("2027-12-25")).toBe("chanukah");
  });
  it("never offered in Chanukah: no Friday + Mutze Shabbes question, no closed-day offer for the Shabbes (both Chanukah Shabbosim)", () => {
    for (const fri of ["2027-12-24", "2027-12-31", "2026-12-04", "2026-12-11"]) expect(friMutzeOffered(fri, S), fri).toBe(false);
    for (const sat of ["2027-12-25", "2028-01-01", "2026-12-05", "2026-12-12"]) expect(closedDayOffer(sat, "2026-11-29", S, shabbes), sat).toBeNull();
  });
  it("picked by the customer: 2 full days ($165 item = $330), the closed-day note the other Chanukah closed days use", async () => {
    expect(chanukahFriSun({ eventDate: "2027-12-24", pickupDate: "2027-12-26" }, S)).toBe(true);
    const r = await bestOfferFor(db, { id: 0, customerId: null, eventDate: "2027-12-24", pickupDate: "2027-12-26", spanDays: 0 }, softHop(), S, none);
    expect(r).toEqual({ discountCents: -16500, note: "Closed day: 2 days" });
    expect(16500 - r.discountCents).toBe(33000);
    const two = await bestOfferFor(db, { id: 0, customerId: null, eventDate: "2027-12-24", pickupDate: "2027-12-26", spanDays: 0 }, softHop(2), S, none);
    expect(33000 - two.discountCents).toBe(66000); // each item two full days
  });
  it("a Chanukah Friday picked up Saturday night (the usual Chanukah Friday) stays one day", async () => {
    const r = await bestOfferFor(db, { id: 0, customerId: null, eventDate: "2027-12-24", pickupDate: "2027-12-25", spanDays: 0 }, softHop(), S, none);
    expect(r.discountCents).toBe(0);
  });
  it("a saved booking (phone, website or staff, the same totals step): Friday Dec 24 to Sunday Dec 26 totals $330 before delivery and tax", async () => {
    const [p] = await db.select().from(schema.products).where(eq(schema.products.name, "Soft Hop"));
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2027-12-24", pickupDate: "2027-12-26", subtotalCents: 0, holdExpiresAt: new Date(Date.now() + 600_000) } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: p.priceCents });
    const { refreshOrderTotals } = await import("@/lib/orders");
    await refreshOrderTotals(o.id);
    const [row] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(p.priceCents).toBe(16500);
    expect(row.subtotalCents).toBe(33000);
    expect(row.offerNote).toBe("Closed day: 2 days");
  });
  it("a regular week keeps its 1.5: Shabbes Jan 15, 2028 booked Friday to Sunday is $247.50", async () => {
    expect(holidayWeek("2028-01-14")).toBeNull();
    const offer = closedDayOffer("2028-01-15", "2027-12-01", S, shabbes);
    expect(offer).toEqual({ before: "2028-01-14", after: "2028-01-16", days: 1.5, spanDays: 1.5 });
    const r = await bestOfferFor(db, { id: 0, customerId: null, eventDate: "2028-01-14", pickupDate: "2028-01-16", spanDays: 1.5 }, softHop(), S, none);
    expect(16500 - r.discountCents).toBe(24750);
  });
});

describe("decision 38: whole simulated calls", () => {
  const book = (mmdd: string, sid: string) => simulateCall({ sid, from: `+1845558${sid.slice(-4)}`, keys: ["1", "1", "1", null, "1", mmdd], endCall: false, maxSteps: 40 });
  it("Chanukah Shabbes (Dec 25, 2027): no Friday to Sunday offer and no price; the Saturday is Mutze Shabbes (Abraham, Nov 30, 2026, 1:04 AM)", async () => {
    const r = await book("1225", "CA381225");
    expect(r.problems, transcript(r)).toEqual([]);
    const heard = r.steps.flatMap((s) => s.said).join(" ");
    expect(heard, transcript(r)).toContain("We are closed on Shabbes. We will deliver your rental on Mutze Shabbes");
    expect(heard).not.toMatch(/You can get it the day before|keep it until Sunday|one and a half days/);
    expect(r.steps.some((s) => s.action === "closed-offer")).toBe(false);
  });
  it("Chanukah Friday (Dec 24, 2027): book it for Friday or pick another date; the caller is not asked about Mutze Shabbes", async () => {
    const r = await book("1224", "CA381224");
    expect(r.problems, transcript(r)).toEqual([]);
    const last = r.steps.filter((s) => s.said.length).at(-1)!;
    expect(last.said.join(" "), transcript(r)).toContain("To book the Soft Hop for Friday, December twenty-fourth, press 1.");
    expect(r.steps.flatMap((s) => s.said).join(" ")).not.toMatch(/Mutze Shabbes|one and a half days/i);
  });
  it("regular week (Shabbes Jan 15, 2028): the 1.5 offer still plays, $247.50", async () => {
    const r = await book("0115", "CA380115");
    expect(r.problems, transcript(r)).toEqual([]);
    const offer = r.steps.find((s) => s.action === "closed-offer");
    expect(offer, transcript(r)).toBeTruthy();
    expect(offer!.said.join(" ")).toContain("You can get it the day before, on Friday, January fourteenth, and keep it until Sunday, January sixteenth, at 9:00 AM, for a total of 247 dollars and 50 cents.");
  });
});
