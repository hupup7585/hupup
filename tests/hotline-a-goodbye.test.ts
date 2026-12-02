import { beforeAll, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A (Dec 1, 2026), items 1 and 2: the goodbye step.
   1. A payment step that ends the call with nothing paid never hangs up silently: the before-payment goodbye
      ("Thank you for calling Hup Up Attractions" and the shared "Bye for now!").
   2. A caller charged after an item was booked by someone else (Needs attention) never hears the paid ending (Line 7)
      or the someone-home line; the waiting line for that case, then the before-payment goodbye. Simulated calls. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAgoodbye", fromNumber: "+18455550190", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";

const call = (action: string, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAgoodbye" }, callSid: "CAgoodbye", from: "+18455550190" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const PAID_END = "We look forward to serving you again.";

async function order(status: string, paid: boolean) {
  const [o] = await db
    .insert(schema.orders)
    .values({ status: status as never, channel: "PHONE", eventDate: "2027-03-10", pickupDate: "2027-03-11", subtotalCents: 20000, totalCents: 20000, paidCents: paid ? 20000 : 0, deliveryAddress: "1 Forest Rd, Monroe, NY 10950" })
    .returning();
  return o.id;
}

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});

describe("Hotline A item 1: nothing paid, the call never ends in silence", () => {
  it("no order: the before-payment goodbye, then the hang-up", async () => {
    h.session.data = {};
    const xml = await call("goodbye");
    expect(said(xml)).toContain("Thank you for calling Hup Up Attractions");
    expect(said(xml)).toContain("Bye for now!");
    expect(said(xml)).not.toContain(PAID_END);
    expect(xml).toMatch(/<Hangup\/><\/Response>$/);
  });
  it("an order not paid (a payment path ended the call): the before-payment goodbye", async () => {
    h.session.data = { placedOrderId: await order("PENDING_PAYMENT", false) };
    const xml = await call("goodbye");
    expect(said(xml)).toContain("Thank you for calling Hup Up Attractions");
    expect(said(xml)).not.toContain(PAID_END);
  });
  it("a real payment: the paid ending (Line 7), as before", async () => {
    h.session.data = { placedOrderId: await order("CONFIRMED", true) };
    const xml = await call("goodbye");
    expect(said(xml)).toContain(PAID_END);
    expect(said(xml)).not.toContain("Thank you for calling Hup Up Attractions Bye");
  });
});

describe("Hotline A item 2: charged, but an item was booked by someone else (Needs attention)", () => {
  it("never the paid ending or the someone-home line; the before-payment goodbye", async () => {
    h.session.data = { placedOrderId: await order("NEEDS_ATTENTION", true) };
    const xml = await call("goodbye");
    expect(said(xml)).not.toContain(PAID_END);
    expect(said(xml)).not.toContain("someone is home");
    expect(said(xml)).toContain("Thank you for calling Hup Up Attractions");
    expect(said(xml)).toContain("Bye for now!");
  });
  it("its own line waits for Abraham's words (pending, plays nothing until approved)", async () => {
    const { PROMPTS } = await import("@/lib/ivr/prompts");
    expect((PROMPTS as Record<string, { pending?: boolean; text: string }>).paid_not_booked.pending).toBe(true);
    expect((PROMPTS as Record<string, { text: string }>).paid_not_booked.text).not.toMatch(/n't|'re|'ll|'s\b/);
  });
});
