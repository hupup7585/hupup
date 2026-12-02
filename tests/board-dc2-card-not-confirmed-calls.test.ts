import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Board, deep-check item 2 (first call set), moved to the Admin session (the deep-check session silent since 06:30
 * UTC): "Card payment not confirmed" as whole simulated calls, from the first ring through checkout to the card step
 * (tests only). (a) the payment line does not answer; (b) no clear answer, then approved on the second look; (c) no
 * clear answer, then declined; (d) nothing on the second look either: the line, then key 1 for the link by text.
 */
const h = vi.hoisted(() => ({ sms: [] as { to: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({
  sendSms: async (to: string, body: string) => (h.sms.push({ to, body }), { sent: true }),
  sendEmail: async () => ({ sent: true }),
  sendMessage: async () => ({ sent: true }),
  sendOrderText: async () => ({ texted: true }),
}));
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => null }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { simulateCall, transcript, type CallResult } from "./helpers/call-driver";
import { seedPhoneCatalog } from "./helpers/phone-catalog";

const LINE = "We apologize, but we are unable to process your payment at this time.";
const eastern = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "America/New_York" });
const SOFT_HOP = ["1", "1", "1", null, "1"];
const CHECKOUT = ["0", "1", "say:Yossi Friedman", "1", "12", "1", "1", "say:Forest Road", "1", "2", "1", "#", "1", "#"];

/** Sola: "down" (no answer), "approved" (this call's charge), or "none" (declined). */
let sola: "down" | "approved" | "none" = "down";
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.SOLA_PHONEPAY_PIN = "1234";
  process.env.SOLA_API_KEY = "test";
  process.env.ADMIN_PHONE = "+18457777585";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-12T17:00:00Z")); // Tuesday noon, New York: an ordinary open weekday
  process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z";
  await seedPhoneCatalog();
  vi.stubGlobal("fetch", (async (_u: string, init?: RequestInit) => {
    if (sola === "down") throw new Error("Sola down");
    const body = JSON.parse(String(init?.body ?? "{}")) as { xCommand?: string };
    if (body.xCommand === "cc:void" || body.xCommand === "cc:voidrefund") return new Response(JSON.stringify({ xResult: "A" }));
    const [a] = (await db.select().from(schema.phonepayAttempts)).sort((x, y) => y.id - x.id);
    const rows = sola === "approved" && a && body.xCommand !== "Report:Declined" ? [{ xRefNum: `SOLA${a.id}`, xAmount: (a.amountCents / 100).toFixed(2), xEnteredDate: eastern(new Date(Date.now() - 5000)), xInvoice: a.callerPhone ?? "" }] : [];
    return new Response(JSON.stringify({ xResult: "S", xReportData: rows }));
  }) as unknown as typeof fetch);
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete process.env.SOLA_PHONEPAY_PIN;
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

let n = 0;
/** One whole call to the card step; Sola answers "down" until the second look, then `second`. */
async function cardCall(date: string, opts: { dial?: string; second?: typeof sola; keysAfter?: (string | null)[] }): Promise<{ r: CallResult; sid: string; heard: string }> {
  const sid = `CAcncFull${++n}`;
  sola = "down";
  let looks = 0;
  const r = await simulateCall({
    sid,
    from: `+184555${String(70000 + n).padStart(5, "0")}`,
    keys: [...SOFT_HOP, date, "1", ...CHECKOUT, ...(opts.keysAfter ?? [null, null, null, null])],
    dial: () => ({ DialCallStatus: opts.dial ?? "completed" }),
    before: (action) => {
      vi.setSystemTime(new Date(Date.now() + 8000));
      process.env.HUP_CALENDAR_NOW = new Date().toISOString();
      // the second look in Sola is the step after the hold music (pay-unconfirmed, twice)
      if (action === "pay-unconfirmed" && ++looks === 2 && opts.second) sola = opts.second;
    },
  });
  return { r, sid, heard: r.steps.flatMap((s) => s.said).join(" ") };
}
const orderOf = async (sid: string) => (await db.select().from(schema.orders).where(eq(schema.orders.callSid, sid)))[0];
const clean = (r: CallResult) => expect(r.problems, transcript(r)).toEqual([]);

describe("card payment not confirmed: whole calls", () => {
  it("(a) the payment line does not answer (Abraham, Dec 1, 2026): not a try, the retry line (press 1); a silent caller: asked twice, then the call ends; items still held", async () => {
    h.sms = [];
    const { r, sid, heard } = await cardCall("0302", { dial: "no-answer" });
    clean(r);
    expect(heard, transcript(r)).toContain("We are sorry, your card did not go through. To try again, press 1.");
    expect(heard).not.toContain(LINE);
    expect(r.ended).toBe("hangup");
    const o = await orderOf(sid);
    expect(o.status).toBe("PENDING_PAYMENT");
    expect(o.paidCents).toBe(0);
  });
  it("(b) no clear answer, then approved on the second look: paid and confirmed, no alert", async () => {
    h.sms = [];
    const { r, sid, heard } = await cardCall("0303", { second: "approved" });
    clean(r);
    expect(heard, transcript(r)).toContain("Your payment was approved");
    expect(heard).not.toContain(LINE);
    const o = await orderOf(sid);
    expect(o.paidCents).toBe(o.totalCents);
    expect(h.sms.some((m) => m.body.startsWith("Card payment not confirmed"))).toBe(false);
  });
  it("(c) no clear answer, then declined on the second look: the usual 'did not go through', never the not-confirmed line", async () => {
    h.sms = [];
    const { r, sid, heard } = await cardCall("0304", { second: "none" });
    clean(r);
    expect(heard, transcript(r)).toContain("your card did not go through");
    expect(heard).not.toContain(LINE);
    expect((await orderOf(sid)).paidCents).toBe(0);
  });
  it("(d) nothing on the second look either (Abraham, Dec 1, 2026): back to the retry line; key 1 = the payment line again", async () => {
    h.sms = [];
    // stay on for the card, then key 1 on the retry line (the payment line again)
    const { r, sid, heard } = await cardCall("0305", { keysAfter: [null, "1", null, null, null] });
    clean(r);
    expect(heard, transcript(r)).toContain("We are sorry, your card did not go through. To try again, press 1.");
    expect(heard).not.toContain(LINE);
    expect(r.steps.filter((x) => x.action.startsWith("phonepay-go")).length).toBeGreaterThanOrEqual(3); // the option, the try, the retry
    const o = await orderOf(sid);
    expect(o.paidCents).toBe(0);
  });
});
