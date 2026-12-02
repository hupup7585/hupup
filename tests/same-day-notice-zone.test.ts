import { afterAll, describe, expect, it, vi } from "vitest";

/* Same-day delivery notice (Abraham, Nov 27, 2026, 12:47 AM): right after the address is saved, when a day in the cart
   is today: one notice with both ranges; the after-hours version when customer service (key 4) is closed. */
const h = vi.hoisted(() => ({ open: true, kind: "local" as "local" | "area", session: { callSid: "CAzone", fromNumber: "+18455550818", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" } }));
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
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => h.open, effectiveLine: () => ({ on: true, schedule: {} }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: h.kind === "local" ? "Kiryas Joel" : "Monroe", feeCents: 2000, kind: h.kind }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { todayISO, addDays } from "@/lib/dates";
// "Today" is a Monday at noon (Eastern), so the test never depends on the real day (it failed on Saturdays, when
// today is closed for Shabbes)
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2027-01-11T17:00:00Z"));
afterAll(() => void vi.useRealTimers());
const PINNED = process.env.HUP_CALENDAR_NOW; // the test setup's pinned day, put back after each test
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = PINNED;
});

const call = (action: string) => handleVoice({ action, query: new URLSearchParams(), body: { CallSid: "CAzone" }, callSid: "CAzone", from: "+18455550818" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]).join(" ");

async function cartFor(date: string) {
  const [c] = await db.insert(schema.categories).values({ name: `Cat ${Math.random()}`, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 3, active: true }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: date, pickupDate: addDays(date, 1), holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  h.session.data = { dayOrderIds: [o.id], address: "1 Forest Rd, Monroe, NY 10950", town: "Monroe" };
}

describe("same-day notice after the address", () => {
  // (Admin still keeps the ranges and the close-by areas for the website and records)
  it("customer service open: the open version; closed: the after-hours version", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    // An ordinary open weekday, noon (Wednesday, January 13, 2027, as the phone baseline): with the real clock this test
    // failed every Saturday night before the Motzei Shabbes opening time (customer service not open yet)
    process.env.HUP_CALENDAR_NOW = "2027-01-13T17:00:00.000Z";
    await cartFor("2027-01-13");
    h.open = true;
    const x1 = await call("addr-price");
    expect(said(x1)).toContain("please call our customer service after the order was placed");
    h.open = false;
    expect(said(await call("addr-price"))).toContain("please leave a message for customer service after the order was placed");
    vi.useRealTimers();
  });
  it("no notice when no day in the cart is today", async () => {
    await cartFor(addDays(todayISO(), 5));
    expect(said(await call("addr-price"))).not.toContain("same-day");
  });
});

/* Hand-off from the feature-builds session (Dec 2026): the same-day notice treated ALL of Saturday as Shabbes, so a
   booking made Saturday night after Shabbes still got the closed (after-hours) version. Shabbes is judged by the clock
   (candle lighting to the end, bookingLock); after it, customer service's own Saturday-night hours decide. */
describe("same-day notice on Saturday night after Shabbes", () => {
  it("Saturday 9:30 PM (Shabbes out), customer service open on its Saturday-night hours: the open version", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    process.env.HUP_CALENDAR_NOW = "2027-01-17T02:30:00.000Z"; // Sat Jan 16, 2027, 9:30 PM ET
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-17T02:30:00Z"));
    await cartFor("2027-01-16");
    h.open = true;
    const xml = said(await call("addr-price"));
    expect(xml).toContain("please call our customer service after the order was placed");
    expect(xml).not.toContain("please leave a message for customer service");
    vi.useRealTimers();
  });
  it("Saturday 2 PM (still Shabbes): never the open version, even if the line's hours say open", async () => {
    process.env.HUP_CALENDAR_NOW = "2027-01-16T19:00:00.000Z"; // Sat Jan 16, 2027, 2:00 PM ET
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-16T19:00:00Z"));
    await cartFor("2027-01-16");
    h.open = true;
    expect(said(await call("addr-price"))).not.toContain("please call our customer service after the order was placed");
    vi.useRealTimers();
  });
});

