import { beforeEach, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A, star list (Dec 2026): star = one step back.
   - Address read-back: star went to the street, skipping the unit question; now the unit question when the house has
     one (a one-family house in the directory never asks it: the street, as before).
   - Terms: star went to the cart, skipping the checkout steps; now the order-texts question (Box 49) when it was asked
     on this call, else the directions step (Box 34).
   - Payment link by text, the order-texts question: star counted as an unclear answer and the second time was recorded
     as declining order texts; now it goes back to the "this number or another" step and records nothing.
   Simulated calls. */
const h = vi.hoisted(() => ({ units: "ask" as "none" | "units" | "ask", session: { callSid: "CAstar", fromNumber: "+18455550170", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() } }));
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
vi.mock("@/lib/directory", async (orig) => ({ ...(await orig<typeof import("@/lib/directory")>()), directoryHouseUnits: async () => h.units }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";

const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAstar", ...body }, callSid: "CAstar", from: "+18455550170" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

beforeEach(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.HUP_CALENDAR_NOW = "2027-01-13T17:00:00.000Z"; // an ordinary Wednesday at noon
  h.session.data = { house: "12", street: "Forest Road", zip: "10950", town: "Monroe", address: "12 Forest Road, Monroe, NY 10950" };
});

describe("star = one step back", () => {
  it("address read-back: the unit question when the house may have one", async () => {
    h.units = "ask";
    expect(redirect(await call("addr-readback-choice", { Digits: "*" }))).toBe("addr-unit-ask");
    h.units = "units";
    expect(redirect(await call("addr-readback-choice", { Digits: "*" }))).toBe("addr-unit-ask");
  });
  it("address read-back, a one-family house (no unit question): the street, as before", async () => {
    h.units = "none";
    expect(redirect(await call("addr-readback-choice", { Digits: "*" }))).toBe("addr-street");
  });
  it("terms: the order-texts question when it was asked on this call, else the directions step; never the cart", async () => {
    h.session.data = { ...h.session.data, smsConsent: "yes" };
    expect(redirect(await call("terms-answer", { Digits: "*" }))).toBe("sms-consent?n=1");
    h.session.data = { ...h.session.data, smsConsent: "existing" };
    expect(redirect(await call("terms-answer", { Digits: "*" }))).toBe("directions");
  });
  it("payment link by text, order-texts question: star goes back to 'this number or another', nothing recorded", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-01-20", pickupDate: "2027-01-21", subtotalCents: 20000, holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
    h.session.data = { ...h.session.data, txPhone: "+18455550170" };
    expect(redirect(await call("pay-consent-answer", { Digits: "*" }, `o=${o.id}&n=1`))).toBe(`tx-which?p=pay&o=${o.id}`);
    expect(await db.select().from(schema.smsConsents)).toEqual([]);
  });
});
