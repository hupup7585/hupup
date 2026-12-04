import { describe, expect, it, vi } from "vitest";

/* PH-30 (Dec 2, 2026): a technical error after the card was approved. Today: the error line and the before-payment
   goodbye. Options: the approved payment line with the order number, or its own line (draft). Never charged again. */
const h = vi.hoisted(() => ({ overrides: {} as Record<string, unknown>, paid: true, failNext: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.overrides }));
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => {
    throw new Error("broken step");
  },
  getSession: async () => ({ callSid: "CApaid", orderId: 1234, data: {}, status: "in_progress", outcome: "checked_out" }),
  updateSession: async () => ({}),
}));
vi.mock("@/lib/orders", async (orig) => ({
  ...(await orig<typeof import("@/lib/orders")>()),
  // the step's own read fails once (the technical error); the error ending's read then works
  getPaymentGroup: async () => {
    if (h.failNext) {
      h.failNext = false;
      throw new Error("database hiccup");
    }
    return h.paid ? { paid: true, due: 0, primary: { order: { status: "PAID" } }, orders: [{ order: { status: "PAID" } }] } : { paid: false, due: 5000, primary: { order: { status: "HOLD" } }, orders: [{ order: { status: "HOLD" } }] };
  },
}));

import { PROMPTS } from "@/lib/ivr/prompts";
import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";

const brokenCall = () => ((h.failNext = true), handleVoice({ action: "pay-approved", query: new URLSearchParams("o=1234"), body: { CallSid: "CApaid" }, callSid: "CApaid", from: "+18455550145" }));

describe("PH-30: technical error after the payment went through", () => {
  it("(a) today: the error line and the before-payment goodbye", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    expect((SETTING_DEFAULTS as Record<string, unknown>).errorAfterPaid).toBe("today");
    const xml = await brokenCall();
    expect(xml).toContain("Our phone system is having a technical problem right now.");
    expect(xml).toContain(PROMPTS.goodbye_thanks_calling.text);
    expect(xml).not.toContain("Your payment was approved");
  });
  it("(b) the approved payment line with the order number, then Bye for now; the call ends, no payment step", async () => {
    await saveSetting("errorAfterPaid" as never, "approved" as never);
    const xml = await brokenCall();
    expect(xml).toContain("Thank you! Your payment was approved, and your booking is confirmed. Your order number is");
    expect(xml).not.toContain("Oops");
    expect(xml).toContain("Bye for now!");
    expect(xml).toMatch(/<Hangup\/><\/Response>$/);
    expect(xml).not.toMatch(/phonepay|pay-card|sola/);
  });
  it("nothing paid yet: the usual error lines", async () => {
    h.paid = false;
    expect(await brokenCall()).toContain("Our phone system is having a technical problem right now.");
    h.paid = true;
  });
  it("(c) its own line only once approved", async () => {
    await saveSetting("errorAfterPaid" as never, "own_words" as never);
    expect(await brokenCall()).toContain("Our phone system is having a technical problem right now. Please call us back");
    h.overrides = { tech_error_paid: { text: PROMPTS.tech_error_paid.text, approvedAt: new Date() } };
    const xml = await brokenCall();
    expect(xml).toContain("Oops, something went wrong on our end, but your payment was approved and your booking is confirmed. Your order number is");
    expect(xml).toContain("Bye for now!");
    h.overrides = {};
    await saveSetting("errorAfterPaid" as never, "today" as never);
  });
});
