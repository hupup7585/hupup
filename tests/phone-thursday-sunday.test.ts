import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/* Thursday to Sunday on the phone (Abraham, Dec 1, 2026, open question A31 / #16: "yes, but not during Chanukah weeks",
   the same rule as the website and offers). Box 18 on a Thursday adds key 4: kept to Sunday, picked up Monday, at 1.5
   times the rental. Its two lines wait for Abraham's OK, so the step works on preview only until he approves them.
   Simulated calls. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAthusun", fromNumber: "+18455550161", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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
import { saveSetting } from "@/lib/settings";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAthusun", ...body }, callSid: "CAthusun", from: "+18455550161" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]).join(" ");

const THU = "2027-01-14"; // a plain Thursday (no holiday)
const CHANUKAH_THU = "2026-12-10"; // Chanukah 2026 (Dec 4-12)
const KEY4 = "To keep it from Thursday to Sunday, picked up on Monday, for 300 dollars, press 4.";
let castle = 0;
let ocean = 0;
const env = process.env.VERCEL_ENV;

beforeAll(async () => {
  await (await import("@/lib/settings")).saveSetting("thuSunWeekendWords" as never, false as never); // the line before P21 (Abraham, Dec 3, 2026); P21 has its own test
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T17:00:00Z"));
  await saveSetting("offerThuSunOn", true);
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Royal Castle", priceCents: 20000, quantity: 5, active: true }).returning())[0].id;
  const [oc] = await db.insert(schema.categories).values({ name: "Ocean Balls", sortOrder: 4, active: true }).returning();
  ocean = (await db.insert(schema.products).values({ categoryId: oc.id, name: "500 Ocean Balls", priceCents: 5000, quantity: 5, active: true }).returning())[0].id;
});
afterEach(() => {
  if (env === undefined) delete process.env.VERCEL_ENV;
  else process.env.VERCEL_ENV = env;
  h.session.data = {};
  h.session.orderId = null;
});

describe("Thursday to Sunday on the phone (A31 / #16)", () => {
  it("preview, a plain Thursday: Box 18 offers key 4 at 1.5 times the rental; key 4 says the price and the Monday pickup", async () => {
    process.env.VERCEL_ENV = "preview";
    const box18 = await call("date-ask", {}, `p=${castle}&d=${THU}`);
    expect(said(box18)).toContain(KEY4);
    expect(box18).toContain("w=1");
    const xml = await call("box18-choice", { Digits: "4" }, `p=${castle}&d=${THU}&t=1&w=1`);
    expect(said(xml)).toBe("For Thursday to Sunday, you will be charged for only one and a half days, a total of 300 dollars. Your rental will be picked up on Monday, January eighteenth. Please make sure it is ready outside on time.");
    expect(redirect(xml)).toBe(`qty?p=${castle}&d=${THU}`);
    expect(h.session.data.thuSunDays).toEqual([THU]);
  });

  it("the rental is held Thursday through the Monday pickup, and charged the Thursday to Sunday offer (1.5 times)", async () => {
    process.env.VERCEL_ENV = "preview";
    await call("box18-choice", { Digits: "4" }, `p=${castle}&d=${THU}&t=1&w=1`);
    await call("add", {}, `p=${castle}&d=${THU}&q=1`);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.eventDate, THU));
    expect(o.pickupDate).toBe("2027-01-18");
    const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id));
    expect(items.map((i) => i.productId)).toEqual([castle]);
    const { bestOffer } = await import("@/lib/offers");
    const { getSettings } = await import("@/lib/settings");
    // the price said (300 dollars) is the price charged: 200 + half a day more (the offer's own rule)
    expect(await bestOffer(db as never, o.id, (await getSettings()) as never)).toMatchObject({ discountCents: -10000, note: "Thursday to Sunday: 1.5 times the rental" });
  });

  it("key 1 after key 4: this Thursday only again (picked up as usual)", async () => {
    process.env.VERCEL_ENV = "preview";
    await call("box18-choice", { Digits: "4" }, `p=${castle}&d=${THU}&t=1&w=1`);
    await call("box18-choice", { Digits: "1" }, `p=${castle}&d=${THU}&t=1&w=1`);
    expect(h.session.data.thuSunDays).toEqual([]);
  });

  it("never in a Chanukah week (the website and offers rule)", async () => {
    process.env.VERCEL_ENV = "preview";
    expect(said(await call("date-ask", {}, `p=${castle}&d=${CHANUKAH_THU}`))).not.toContain("Thursday to Sunday");
  });

  it("not for ocean balls (the offer charges the rentals only); not on other days; not when the Owner switched it off", async () => {
    process.env.VERCEL_ENV = "preview";
    expect(said(await call("date-ask", {}, `p=${ocean}&d=${THU}`))).not.toContain("Thursday to Sunday");
    expect(said(await call("date-ask", {}, `p=${castle}&d=2027-01-13`))).not.toContain("Thursday to Sunday");
    await saveSetting("offerThuSunOn", false);
    expect(said(await call("date-ask", {}, `p=${castle}&d=${THU}`))).not.toContain("Thursday to Sunday");
    await saveSetting("offerThuSunOn", true);
  });

  it("the live line: nothing changes until Abraham approves the two lines (no key 4; 4 is not a choice)", async () => {
    process.env.VERCEL_ENV = "production";
    const box18 = await call("date-ask", {}, `p=${castle}&d=${THU}`);
    expect(said(box18)).not.toContain("Thursday to Sunday");
    expect(box18).not.toContain("w=1");
    expect(redirect(await call("box18-choice", { Digits: "4" }, `p=${castle}&d=${THU}&t=1&w=1`))).not.toMatch(/^qty/);
    expect(h.session.data.thuSunDays).toBeUndefined();
  });

  it("phone audit: that Thursday confirmed later as a plain date ('another day', no Box 18) is never carried to Monday", async () => {
    process.env.VERCEL_ENV = "preview";
    await call("box18-choice", { Digits: "4" }, `p=${castle}&d=${THU}&t=1&w=1`);
    expect(h.session.data.thuSunDays).toEqual([THU]);
    // the caller removed that rental, then chose "another day" and confirmed the same Thursday (no item yet)
    expect(redirect(await call("date-confirm", { Digits: "1" }, `d=${THU}&a=1`))).toBe("cats");
    expect(h.session.data.thuSunDays).toEqual([]);
  });
});

describe("PH-18: the phone's own switch, the times, and bookings already made", () => {
  it("phone switch off: not offered by phone; on (default) follows the Offers switch", async () => {
    process.env.VERCEL_ENV = "preview";
    const { SETTING_DEFAULTS } = await import("@/lib/settings");
    expect((SETTING_DEFAULTS as Record<string, unknown>).phoneThuSunOn).toBe(true);
    await saveSetting("phoneThuSunOn" as never, false as never);
    expect(said(await call("date-ask", {}, `p=${castle}&d=${THU}`))).not.toContain("Thursday to Sunday");
    await saveSetting("phoneThuSunOn" as never, true as never);
    expect(said(await call("date-ask", {}, `p=${castle}&d=${THU}`))).toContain(KEY4);
  });
  it("times other than 1.5: not offered by phone (the approved words say one and a half days)", async () => {
    process.env.VERCEL_ENV = "preview";
    await saveSetting("thuSunTimes" as never, "2" as never);
    expect(said(await call("date-ask", {}, `p=${castle}&d=${THU}`))).not.toContain("Thursday to Sunday");
    await saveSetting("thuSunTimes" as never, "1.5" as never);
  });
  it("a booking already made keeps its 1.5 times when the Owner switches the offer off", async () => {
    process.env.VERCEL_ENV = "preview";
    const D = "2027-01-21";
    await call("box18-choice", { Digits: "4" }, `p=${castle}&d=${D}&t=1&w=1`);
    await call("add", {}, `p=${castle}&d=${D}&q=1`);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.eventDate, D));
    expect(o.pickupDate).toBe("2027-01-25");
    const { bestOffer } = await import("@/lib/offers");
    const { getSettings } = await import("@/lib/settings");
    await saveSetting("offerThuSunOn", false);
    expect(await bestOffer(db as never, o.id, (await getSettings()) as never)).toMatchObject({ discountCents: -10000 });
    await saveSetting("offerThuSunOn", true);
  });
});
