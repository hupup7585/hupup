import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/* P18 (Abraham, Dec 3, 2026, 9:48 PM ET; exact words 9:52 PM ET): the Yom Tov cut-off line with items saved says the
   real weekday of the night the closed days end and the time one hour after the end. Behind Admin "Yom Tov Cut-Off
   Line" (today: the closing line). Simulated calls, in-memory database, the calendar clock pinned (Monroe NY). */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string }[], ov: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.ov }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async () => ({ sent: true }),
  sendEmail: async (to: string, subject: string) => (h.emails.push({ to, subject }), { sent: true }),
}));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 1500, kind: "area" }),
}));

import { and, eq, inArray, ne } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleCallStatus, handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { reserveItem } from "@/lib/orders";
import { SETTING_DEFAULTS, getSettings, saveSetting } from "@/lib/settings";
import { bookingCutoff, erevCandleLighting, shabbesEndsAt, sunsetOn } from "@/lib/jewish-calendar";
import { checkBookable } from "@/lib/availability";
import { ensureSession } from "@/lib/ivr/session";
import { cutoffMinutesBeforeCandles } from "@/lib/closing-line";
import { allSlots } from "@/lib/recording-slots";

const PINNED = process.env.HUP_CALENDAR_NOW;
afterEach(() => void (process.env.HUP_CALENDAR_NOW = PINNED));
afterAll(() => void (process.env.HUP_CALENDAR_NOW = PINNED));

let nFrom = 0;
const newFrom = () => `+1845555${String(700 + ++nFrom).padStart(4, "0")}`;
const call = (sid: string, from: string, action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const at = (d: Date) => void (process.env.HUP_CALENDAR_NOW = d.toISOString());
const clock = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

const P1 = "Our orders and payments are closing soon for Shabbes, so we are not able to take an order or card payment at this time. Your order is reserved for you until two hours after the zman of Mutze Shabbes,";
const P3 = "You can call us back right after Shabbes to finish your order, or we can send you a secure payment link by text or email. The link will open right after Shabbes, and will stay open for two hours, until";
const P4 = "To receive a payment link by text or email, press 1 now. To hear this message again, press the star key.";
const yt = (s: string) => s.replace("Mutze Shabbes", "Mutze Yom Tov").replace(/Shabbes/g, "Yom Tov");

let pid = 0;
let evDay = 0;
const FRIDAY = "2027-01-15";
let candles: Date, sunset: Date, END: Date;

/** A caller with one item in the cart (HOLD) on a call. */
async function cartCall(sid: string, from: string, data: Record<string, unknown> = {}) {
  await ensureSession(sid, from);
  const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: `2027-02-${String(++evDay).padStart(2, "0")}`, channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(candles.getTime() + 60 * 60_000), callSid: sid });
  if (!r.ok) throw new Error("no hold");
  await db.update(schema.callSessions).set({ orderId: r.orderId, data: { dayOrderIds: [r.orderId], ...data } }).where(eq(schema.callSessions.callSid, sid));
  return r.orderId;
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET ??= "test-secret-for-pay-links-0123456789";
  delete process.env.VERCEL_ENV;
  const c = (await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning())[0].id;
  pid = (await db.insert(schema.products).values({ categoryId: c, name: "Castle Bouncer", priceCents: 12000, quantity: 40, active: true }).returning())[0].id;
  const st = (await getSettings()) as never;
  candles = erevCandleLighting(FRIDAY, st)!;
  sunset = sunsetOn(FRIDAY, st);
  // item 6: Rabbeinu Tam (the default zman, item 7) + 2 hours 1 minute
  END = new Date(shabbesEndsAt("2027-01-16", st)!.getTime() + 121 * 60_000);
});


const A = (day: string) => `Yom Tov is starting soon, so we cannot finish your booking right now. We will save your items until one hour after Yom Tov, ${day === "Saturday" ? "Mutze Shabbes" : `${day} night`}, at`; // Saturday night is Mutze Shabbes (Abraham, Nov 30, 2026)
const B = "Please call us back right after Yom Tov to finish your order. Thank you for calling Hup Up Attractions, and a good Yom Tov.";
import { yomTovSavedUntil } from "@/lib/closing-line";

/** A cut-off call 15 minutes before shkiah on Erev Yom Tov, with one item in the cart. */
async function cutoffCall(erevIso: string, sid: string) {
  const st = (await getSettings()) as never;
  const ss = sunsetOn(erevIso, st);
  const from = newFrom();
  await ensureSession(sid, from);
  const r = await reserveItem({ orderId: null, productId: pid, qty: 1, eventDate: `2027-12-${String(++evDay).padStart(2, "0")}`, channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(ss.getTime() + 60 * 60_000), callSid: sid });
  if (!r.ok) throw new Error("no hold");
  await db.update(schema.callSessions).set({ orderId: r.orderId, data: { dayOrderIds: [r.orderId] } }).where(eq(schema.callSessions.callSid, sid));
  at(new Date(ss.getTime() - 15 * 60_000));
  return { xml: await call(sid, from, "cart"), orderId: r.orderId };
}

describe("P18: the Yom Tov cut-off line with the real weekday and time", () => {
  it("today (the starting value): the Yom Tov closing line plays, as before", async () => {
    expect(SETTING_DEFAULTS.yomTovCutoffLine).toBe("closing");
    const { xml } = await cutoffCall("2027-10-01", "CAp18a"); // Rosh Hashanah 2027
    expect(said(xml)).toContain("Our orders and payments are closing soon for Yom Tov");
    expect(said(xml)).not.toContain("We will save your items");
  });

  it("Yom Tov ending Sunday (Shabbos into Rosh Hashanah, Oct 2027): \"Sunday night\", one hour after the end", async () => {
    await saveSetting("yomTovCutoffLine" as never, "saved" as never, null, "test");
    const st = (await getSettings()) as never;
    const end = shabbesEndsAt("2027-10-03", st)!;
    const until = new Date(end.getTime() + 60 * 60_000);
    const { xml, orderId } = await cutoffCall("2027-10-01", "CAp18b");
    expect(said(xml)).toBe(`${A("Sunday")} ${clock(until)}. ${B}`);
    expect(xml).toMatch(/<Hangup\/>/);
    expect((await order(orderId)).holdExpiresAt?.getTime()).toBe(until.getTime());
  });

  it("Yom Tov ending Tuesday (the last days of Pesach 2028): \"Tuesday night\"", async () => {
    const st = (await getSettings()) as never;
    const until = new Date(shabbesEndsAt("2028-04-18", st)!.getTime() + 60 * 60_000);
    const { xml } = await cutoffCall("2028-04-16", "CAp18c");
    expect(said(xml)).toBe(`${A("Tuesday")} ${clock(until)}. ${B}`);
  });

  it("Yom Tov ending Friday into Shabbos (Pesach 2027, Thursday, Friday, Shabbos): Mutze Shabbes, never \"Saturday night\"", async () => {
    const st = (await getSettings()) as never;
    const until = new Date(shabbesEndsAt("2027-04-24", st)!.getTime() + 60 * 60_000);
    const { xml } = await cutoffCall("2027-04-21", "CAp18d");
    expect(said(xml)).toBe(`${A("Saturday")} ${clock(until)}. ${B}`);
    await saveSetting("yomTovCutoffLine" as never, "closing" as never, null, "test");
  });

  it("the rule: the weekday of the day the cart is saved until, Eastern; the time is always one hour after the end, a clock time", () => {
    const st = SETTING_DEFAULTS as never;
    for (const [lastDay, wd] of [["2027-10-03", "sunday"], ["2028-04-18", "tuesday"], ["2027-04-24", "saturday"], ["2027-10-11", "monday"]] as const) {
      const end = shabbesEndsAt(lastDay, st)!;
      const r = yomTovSavedUntil(new Date(end.getTime() + 2 * 60_000), st);
      expect(r.weekday).toBe(wd);
      expect(r.until.getTime() - r.end.getTime()).toBe(60 * 60_000);
      expect(r.time).toMatch(/^\d{1,2}:\d{2} (AM|PM)$/);
    }
  });

  it("Shabbes alone is not changed (the Shabbes closing line)", async () => {
    await saveSetting("yomTovCutoffLine" as never, "saved" as never, null, "test");
    const { xml } = await cutoffCall("2027-01-15", "CAp18e");
    expect(said(xml)).toContain("closing soon for Shabbes");
    await saveSetting("yomTovCutoffLine" as never, "closing" as never, null, "test");
  });

  it("the recording slots: 7 weekday pieces a, then the time, then piece b, with exactly the approved words", () => {
    const slots = new Map(allSlots().map((s) => [s.key, s.text]));
    for (const d of ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]) {
      expect(slots.get(`yomtov_cutoff_saved_a_${d.toLowerCase()}`)).toBe(A(d));
      expect(PROMPTS[`yomtov_cutoff_saved_${d.toLowerCase()}` as keyof typeof PROMPTS].text).toBe(`${A(d)} {time}. ${B}`);
    }
    expect(slots.get("yomtov_cutoff_saved_b")).toBe(B);
  });
});
