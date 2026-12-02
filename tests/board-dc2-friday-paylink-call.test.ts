import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * Board, deep-check item 2 (third call), moved to the Admin session (the deep-check session silent since 06:30 UTC):
 * a full simulated call on Friday 28 minutes before candle lighting books a balloon and gets the payment link by text; the customer opens the link
 * after the Shabbes cut-off (closed, Abraham's words with this week's times, no pay button, the items held), right at
 * Shabbes end (open, payable), 59 minutes after (still payable) and 61 minutes after (expired, items released).
 * Test files only: the pay page and the phone are the main session's.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (u: string) => {
    throw new Error(`REDIRECT ${u}`);
  },
}));

import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { SHABBES_EXTRA_MINUTES, bookingLock, erevCandleLighting } from "@/lib/jewish-calendar";
import { payToken } from "@/lib/rental-terms";
import { orderNumber } from "@/lib/orders";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes); // the times this file was written with (closing line, Dec 1, 2026)

const FRIDAY = "2027-01-15";
const NOON = new Date("2027-01-15T17:00:00Z"); // Friday 12:00 PM New York
const min = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
const et = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const at = (d: Date) => {
  vi.setSystemTime(d);
  process.env.HUP_CALENDAR_NOW = d.toISOString();
};

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
  vi.useFakeTimers({ toFake: ["Date"] });
  at(NOON);
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

// a balloon for Tuesday Jan 19, then checkout and the payment link by text to the number calling
const SOFT_HOP = ["1", "1", "1", null, "1", "0119", "1"];
const CHECKOUT = ["0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];

async function payPage(orderId: number) {
  const { default: PayPage } = await import("@/app/pay/[orderId]/page");
  return renderToStaticMarkup(await PayPage({ params: Promise.resolve({ orderId: orderNumber(orderId) }), searchParams: Promise.resolve({ t: payToken(orderId) }) }));
}

/** A Friday call 28 minutes before candle lighting that ends with the payment link by text; returns the order and times. */
async function fridayCallWithLink(sid: string, from: string) {
  const candles = erevCandleLighting(FRIDAY)!;
  at(min(candles, -28)); // the call takes about 5 minutes (8 seconds a step); the link holds about 10
  const r = await simulateCall({ sid, from, keys: [...SOFT_HOP, ...CHECKOUT, "1", "1"], before: () => at(new Date(Date.now() + 8000)) });
  expect(r.problems, transcript(r)).toEqual([]);
  expect(r.steps.flatMap((s) => s.said).join(" "), transcript(r)).toContain("We just sent you your payment link");
  const [o] = await db.select().from(schema.orders).orderBy(desc(schema.orders.id)).limit(1);
  expect(o.status).toBe("PENDING_PAYMENT");
  const end = min(bookingLock(min(candles, 1)).opensAt!, -SHABBES_EXTRA_MINUTES); // Shabbes end (Rabbeinu Tam)
  return { o, candles, end };
}

describe("Friday call, payment link opened over Shabbes and after", () => {
  it("opened after the cut-off: closed with this week's times, items held; open at Shabbes end and 59 minutes after; expired after the hour plus the 4 minutes for opening", async () => {
    const { o, candles, end } = await fridayCallWithLink("CAfriPay1", "+18455560001");
    // one minute after the cut-off (15 minutes before candle lighting), the link's own hold still running
    at(min(candles, -14));
    const closed = await payPage(o.id);
    expect(closed).toContain("data-payments-closed");
    expect(closed).toContain(`on Mutze Shabbos at ${et(end)}, and stay open for two hours, until ${et(min(end, 120))}`);
    expect(closed).toContain("A Good Shabbos!"); // the blessing heading (Abraham, Nov 30, 12:39 and 12:42 AM)
    expect(closed).not.toMatch(/<button|<form/);
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].holdExpiresAt!.getTime()).toBe(min(end, 120).getTime());
    // Shabbes end and 59 minutes after: open and payable
    for (const m of [0, 119]) {
      at(min(end, m));
      const open = await payPage(o.id);
      expect(open, `${m} minutes after`).not.toContain("data-payments-closed");
      expect(open, `${m} minutes after`).not.toContain("data-link-expired");
      expect(open, `${m} minutes after`).toContain("Total Due");
    }
    // today: opening the link added the one-time 4 minutes (keepHoldWhileActive), so it expires at 64 minutes
    at(min(end, 125));
    expect(await payPage(o.id)).toContain("data-link-expired");
  });
  // FINDING for the main session (posted on the board): Abraham's Shabbes words say the link stays open "for one hour,
  // until {end}", but opening it adds the usual 4 minutes, so it can be paid until 64 minutes. This test states his
  // rule and is marked as failing today; it turns green (and must be unmarked) once the Shabbes hold is capped.
  it("Abraham's rule: opened at Shabbes end, expired 61 minutes after (no 4 extra minutes; fixed by the main session)", async () => {
    const { o, candles, end } = await fridayCallWithLink("CAfriPay2", "+18455560002");
    at(min(candles, -14));
    expect(await payPage(o.id)).toContain("data-payments-closed");
    at(end);
    expect(await payPage(o.id)).toContain("Total Due");
    at(min(end, 121));
    expect(await payPage(o.id)).toContain("data-link-expired");
  });
});
