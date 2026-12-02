import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 2:58 PM, V25: a card try started just before the Erev Shabbes cut-off whose main PhonePay
   line never answered went on to dial Sola's backup number after the cut-off. Now past the cut-off the backup is not
   dialed (nothing was charged): the try is closed and the cart is saved as at any other step. */
const h = vi.hoisted(() => ({ sms: [] as { to: string; body: string; event?: string }[], emails: [] as { subject: string; text: string }[], real: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "test" }), cookies: async () => ({ get: () => undefined, set: () => {} }) }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { url: u }); } }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", async (orig) => {
  const real = await orig<typeof import("@/lib/notify")>();
  return {
    ...real,
    sendSms: async (to: string, body: string, opts: { event?: string } = {}) => {
      h.sms.push({ to, body, event: opts.event });
      return h.real ? real.sendSms(to, body, opts as never) : { sent: true };
    },
    sendEmail: async (_to: string, subject: string, text: string) => (h.emails.push({ subject, text }), { sent: true }),
  };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { caller, pendingOrder, redirect } from "./helpers/payment-check2-common";

const FROM = "+18455550177";

/** Sola's report: "down" (every look fails), or these approved rows (none = declined). */
let sola: "down" | Record<string, string>[] = "down";
const fetcher = (async (_u: string, init: { body: string }) => {
  if (sola === "down") throw new Error("Sola down");
  const cmd = JSON.parse(init.body).xCommand;
  if (cmd === "cc:void" || cmd === "cc:voidrefund") return new Response(JSON.stringify({ xResult: "A" }));
  return new Response(JSON.stringify({ xResult: "S", xReportData: cmd === "Report:Declined" ? [] : sola }));
}) as unknown as typeof fetch;

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.SOLA_API_KEY = "test";
  process.env.AUTH_SECRET ??= "test-secret-for-pay-links-0123456789";
  process.env.ADMIN_PHONE = "+18457777585";
  process.env.ADMIN_EMAIL = "owner@example.test";
  globalThis.fetch = fetcher;
});
afterEach(() => {
  h.sms = [];
  h.emails = [];
  h.real = false;
  vi.useRealTimers();
});

let n = 0;
async function cardTry(sid: string, opts: { solaSeen?: string } = {}) {
  n++;
  const o = await pendingOrder(`2027-02-${String(n + 2).padStart(2, "0")}`, sid);
  const [a] = await db.insert(schema.phonepayAttempts).values({ orderId: o, callSid: sid, amountCents: 15000, startedAt: new Date(Date.now() - 90_000), tryNumber: 1, callerPhone: FROM, solaSeen: opts.solaSeen ?? null }).returning();
  return { o, a: a.id, call: caller(sid, FROM) };
}
const order = async (o: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, o)))[0];


const PINNED = process.env.HUP_CALENDAR_NOW;

describe("V25 backup number past the Shabbes cut-off", () => {
  it("Friday Jan 15, 2027, 4:36:30 PM (past the cut-off, 16 minutes before shkiah since Dec 1): no backup dial; the try is closed", async () => {
    const { o, a, call } = await cardTry("CAv25");
    process.env.HUP_CALENDAR_NOW = "2027-01-15T21:36:30.000Z";
    try {
      const xml = await call("phonepay-done", { DialCallStatus: "no-answer" }, `o=${o}&a=${a}`);
      expect(xml).not.toContain("<Dial");
      const [t] = await db.select().from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.id, a));
      expect(t.endedAt).not.toBeNull();
      expect(t.note).toMatch(/backup not dialed/);
    } finally {
      process.env.HUP_CALENDAR_NOW = PINNED;
    }
  });
  it("a weekday afternoon: the backup number is dialed as before", async () => {
    const { o, a, call } = await cardTry("CAv25b");
    process.env.HUP_CALENDAR_NOW = "2027-01-13T19:00:00.000Z";
    try {
      const xml = await call("phonepay-done", { DialCallStatus: "no-answer" }, `o=${o}&a=${a}`);
      expect(xml).toContain("<Dial");
    } finally {
      process.env.HUP_CALENDAR_NOW = PINNED;
    }
  });
});
