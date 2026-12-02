import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * "Please make sure someone is home to receive it." (Abraham, Nov 30, 2026, 12:56 PM ET, final; replaces item 26): it
 * no longer plays after the delivery date is confirmed. It plays ONCE, at the end of the call: after the card payment
 * is approved and the order confirmation with the dates, right before the last line ("... Thank you for calling Hup Up
 * Attractions! Bye for now!"). Delivery bookings only, never twice in a call. Whole simulated calls and call steps on
 * the in-memory database.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { simulateCall, transcript, type CallResult } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { PROMPTS } from "@/lib/ivr/prompts";

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z")); // Tuesday noon, New York
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  await seedPhoneCatalog();
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { ensureSession, updateSession } from "@/lib/ivr/session";
import { handleVoice } from "@/lib/ivr/flow";

const HOME = PROMPTS.delivery_someone_home.text;
const LAST = PROMPTS.disconnect_goodbye.text;
const lines = (r: CallResult) => r.steps.flatMap((s) => s.said);
const count = (r: CallResult) => lines(r).filter((l) => l.includes(HOME)).length;
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));
let n = 0;
/** A paid (or unpaid) booking placed on this call, then the goodbye step. */
async function goodbyeFor(opts: { paid: boolean; address: string | null; heard?: boolean }) {
  const sid = `CA26g${++n}`;
  await ensureSession(sid, `+1845555${String(2700 + n)}`);
  const [o] = await db.insert(schema.orders).values({ status: opts.paid ? "CONFIRMED" : "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-01-19", pickupDate: "2027-01-20", deliveryAddress: opts.address, subtotalCents: 20000, totalCents: 20000, paidCents: opts.paid ? 20000 : 0, callSid: sid } as never).returning();
  await updateSession(sid, { orderId: o.id, data: { placedOrderId: o.id, ...(opts.heard ? { someoneHomeSaid: true } : {}) } as never });
  const xml = String(await handleVoice({ action: "goodbye", query: new URLSearchParams(), body: { CallSid: sid }, callSid: sid, from: `+1845555${String(2700 + n)}` }));
  const l = said(xml.replace(/&apos;/g, "'"));
  return { sid, lines: l.length ? [...(l[0] === HOME ? [HOME] : []), l.filter((x) => x !== HOME).join(" ")].filter(Boolean) : [] };
}

describe("someone-home line: once, at the end of a paid delivery call (Abraham, Nov 30, 2026, 12:56 PM)", () => {
  it("the booking call no longer plays it after the delivery date is confirmed (the added line)", async () => {
    const r = await simulateCall({ sid: "CA26one", from: "+18455552601", keys: ["1", "1", "1", null, "1", "0119", "1"], endCall: false, maxSteps: 60 });
    expect(r.problems, transcript(r)).toEqual([]);
    expect(lines(r).some((l) => /^Successfully added to your cart:/.test(l)), transcript(r)).toBe(true);
    expect(count(r), transcript(r)).toBe(0);
  });
  it("paid delivery booking: the goodbye plays it once, right before the last line", async () => {
    const { sid, lines: l } = await goodbyeFor({ paid: true, address: "12 Forest Road, Monroe" });
    expect(l).toEqual([HOME, LAST]);
    const [s] = await db.select().from(schema.callSessions).where(eq(schema.callSessions.callSid, sid));
    expect((s.data as { someoneHomeSaid?: boolean }).someoneHomeSaid).toBe(true); // never twice in the call
  });
  it("phone bug 10 (deep check X6): a key press can never cut it off: it plays outside any key menu (no Gather), then the call ends", async () => {
    const sid = `CA26k${++n}`;
    await ensureSession(sid, "+18455552799");
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-01-19", pickupDate: "2027-01-20", deliveryAddress: "12 Forest Road, Monroe", subtotalCents: 20000, totalCents: 20000, paidCents: 20000, callSid: sid } as never).returning();
    await updateSession(sid, { orderId: o.id, data: { placedOrderId: o.id } as never });
    const xml = String(await handleVoice({ action: "goodbye", query: new URLSearchParams(), body: { CallSid: sid, Digits: "5" }, callSid: sid, from: "+18455552799" })).replace(/&apos;/g, "'");
    expect(xml).toContain(HOME);
    expect(xml).not.toContain("<Gather");
    expect(xml.trim().endsWith("<Hangup/></Response>")).toBe(true);
  });
  it("already said in this call: not again", async () => {
    expect((await goodbyeFor({ paid: true, address: "12 Forest Road, Monroe", heard: true })).lines).toEqual([LAST]);
  });
  it("a pickup booking (no delivery address): not played", async () => {
    expect((await goodbyeFor({ paid: true, address: null })).lines).toEqual([LAST]);
  });
  it("not paid: no someone-home line and no paid goodbye (as before)", async () => {
    // Hotline A item 1 (Dec 1, 2026): never a silent hang-up; the before-payment goodbye instead
    const { lines } = await goodbyeFor({ paid: false, address: "12 Forest Road, Monroe" });
    expect(lines).not.toContain(HOME);
    expect(lines.join(" ")).not.toContain("We look forward to serving you again");
    expect(lines.join(" ")).toContain("Thank you for calling Hup Up Attractions");
  });
  it("the words are Abraham's, the same sentence as the texts and emails", async () => {
    const { DELIVERY_SOMEONE_HOME } = await import("@/lib/delivery-someone-home");
    expect(HOME).toBe("Please make sure someone is home to receive it.");
    expect(HOME).toBe(DELIVERY_SOMEONE_HOME);
  });
});
