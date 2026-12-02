import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Phone work board, deep-check item 2, one part (website session, Nov 29, 2026; test file only): a full simulated call on
 * Friday sends the payment link just before the Shabbes cut-off; the customer opens it after the cut-off (closed, with
 * Abraham's Shabbes words and the times; the link is kept until one hour after Shabbes, with no 4 extra minutes for opening it), then
 * after Shabbes (open), and at 61 minutes (expired). New York times, Friday Jan 15, 2027: candle lighting 4:37 PM, cut-off 4:22 PM; Shabbes ends
 * (Rabbeinu Tam) Saturday 6:05 PM, so the link is open until 7:05 PM.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9", "user-agent": "UA" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { payToken } from "@/lib/rental-terms";
import { linkExpired } from "@/lib/late-payment";
import { getPaymentGroup } from "@/lib/orders";
import { paymentsClosedLine } from "@/lib/payments-closed";
import { agreeAndPayAction } from "@/app/pay/[orderId]/actions";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes); // the times this file was written with (closing line, Dec 1, 2026)

const SOFT_HOP = ["1", "1", "1", null, "1", "0119", "1"];
const CHECKOUT = ["0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];
const at = (iso: string) => {
  vi.setSystemTime(new Date(iso));
  process.env.HUP_CALENDAR_NOW = iso;
};
/** "Agree and pay": Sola's page (a redirect) or the refusal it gives. */
async function agree(orderId: number): Promise<string> {
  try {
    const r = await agreeAndPayAction(orderId, payToken(orderId), true);
    return r?.error ? `error: ${r.error}` : "no answer";
  } catch (e) {
    const digest = String((e as { digest?: string }).digest ?? (e as Error).message);
    return /NEXT_REDIRECT/.test(digest) ? `redirect: ${digest}` : `throws: ${digest}`;
  }
}

let orderId = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.SOLA_PAYMENTSITE_NAME = "hupupsandbox"; // the card page exists (no payment is made in this test)
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2027-01-15T21:15:00Z"); // Friday 4:15 PM
  await seedPhoneCatalog();
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

describe("Friday payment link through Shabbes (board deep-check 2, one part)", () => {
  it("Friday 4:15 PM: a full call books and sends the payment link by text", async () => {
    const r = await simulateCall({ sid: "CAdc2fri", from: "+18455550888", keys: [...SOFT_HOP, ...CHECKOUT, "1", "1"], before: () => { vi.setSystemTime(new Date(Date.now() + 4000)); process.env.HUP_CALENDAR_NOW = new Date().toISOString(); } });
    expect(r.problems, transcript(r)).toEqual([]);
    expect(r.steps.flatMap((s) => s.said).join(" "), transcript(r)).toContain("We just sent you your payment link");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.callSid, "CAdc2fri"));
    expect(o.status).toBe("PENDING_PAYMENT");
    orderId = o.id;
  });
  it("Friday 4:23 PM (after the cut-off): closed with Abraham's Shabbes words and times; the link is kept until 7:05 PM Saturday", async () => {
    at("2027-01-15T21:23:00Z");
    const line = await paymentsClosedLine();
    expect(line).toContain("Our payments are closed for Shabbos");
    expect(line).toContain("on Mutze Shabbos at 6:05 PM");
    expect(line).toContain("until 8:05 PM"); // two hours (Abraham, Dec 1, 2026, 11:04 PM ET)
    expect(await agree(orderId)).toBe(`error: ${line}`);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
    expect(o.holdExpiresAt!.toISOString().slice(0, 16)).toBe("2027-01-17T01:05"); // Saturday 8:05 PM New York
  });
  it("Saturday 6:04 PM (before Rabbeinu Tam): still closed", async () => {
    at("2027-01-16T23:04:00Z");
    expect(await paymentsClosedLine()).toContain("Our payments are closed for Shabbos");
    expect(await agree(orderId)).toMatch(/^error: Our payments are closed for Shabbos/);
  });
  it("Saturday 6:35 PM (after Shabbes): open; Agree and pay goes on to the secure card page", async () => {
    at("2027-01-16T23:35:00Z");
    expect(await paymentsClosedLine()).toBeNull();
    expect(await linkExpired((await getPaymentGroup(orderId))!.orders)).toBe(false);
    expect(await agree(orderId)).toMatch(/^redirect: .*hupupsandbox/);
  });
  it("Abraham's hour exactly: a link opened after Shabbes gets no 4 extra minutes; 7:04 PM payable, 7:06 PM (61 minutes) expired", async () => {
    at("2027-01-17T01:04:00Z");
    expect(await linkExpired((await getPaymentGroup(orderId))!.orders)).toBe(false); // opened at 6:35 PM: until 8:05 PM
    at("2027-01-17T01:06:00Z");
    expect(await linkExpired((await getPaymentGroup(orderId))!.orders)).toBe(true);
    expect(await agree(orderId)).toBe("error: This payment link has expired.");
  });
  it("a second link sent Friday 4:20 PM, refused at 4:25 PM, not opened after Shabbes: expired at 7:06 PM (61 minutes)", async () => {
    at("2027-01-15T21:20:00Z");
    const [o] = await db
      .insert(schema.orders)
      .values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-01-19", pickupDate: "2027-01-20", subtotalCents: 15000, totalCents: 16219, deliveryAddress: "12 Forest Road, Monroe, NY 10950", holdExpiresAt: new Date(Date.now() + 10 * 60_000) })
      .returning();
    at("2027-01-15T21:25:00Z");
    expect(await agree(o.id)).toMatch(/^error: Our payments are closed for Shabbos/);
    at("2027-01-17T01:04:00Z"); // Saturday 8:04 PM: still open
    expect(await linkExpired((await getPaymentGroup(o.id))!.orders)).toBe(false);
    at("2027-01-17T01:06:00Z"); // 8:06 PM: 121 minutes after Shabbes
    expect(await linkExpired((await getPaymentGroup(o.id))!.orders)).toBe(true);
    expect(await agree(o.id)).toBe("error: This payment link has expired.");
  });
});
