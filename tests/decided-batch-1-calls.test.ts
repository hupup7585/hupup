import { describe, expect, it, vi } from "vitest";

/* Decided items batch 1, simulated calls: P62 the someone-home line (on, decided; off leaves it out) and P80 the
   receipt for an email on file (ask, decided; send skips the question). */
const h = vi.hoisted(() => ({ sent: [] as string[], email: "c@example.com" as string | null, session: { callSid: "CAdec1", fromNumber: "+18455550777", orderId: 77, data: { placedOrderId: 77, payOrder: 77 } as Record<string, unknown>, status: "in_progress", outcome: "checked_out" } }));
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
vi.mock("@/lib/orders", async (orig) => ({
  ...(await orig<typeof import("@/lib/orders")>()),
  getPaymentGroup: async () => ({ paid: true, due: 0, primary: { order: { status: "PAID", paidCents: 10000, deliveryAddress: "12 Forest Rd" }, customer: { id: 1, name: "Cohen", email: h.email } }, orders: [{ order: { status: "PAID", paidCents: 10000, deliveryAddress: "12 Forest Rd" } }] }),
}));
vi.mock("@/lib/phone-receipt", () => ({ sendPhoneReceipt: async (to: string) => (h.sent.push(to), { sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";

const call = (action: string, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAdec1" }, callSid: "CAdec1", from: "+18455550777" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

describe("P62: someone-home line", () => {
  it("on (decided): plays at the paid goodbye; off: left out", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    expect(await call("goodbye")).toContain("Please make sure someone is home to receive it.");
    await saveSetting("someoneHomeLineOn" as never, false as never);
    h.session.data = { placedOrderId: 77, payOrder: 77 };
    expect(await call("goodbye")).not.toContain("someone is home");
    await saveSetting("someoneHomeLineOn" as never, true as never);
  });
});

describe("P80: receipt for an email on file", () => {
  it("ask (decided): the question plays, nothing sent", async () => {
    const x = await call("receipt-email", "o=77");
    expect(x).toContain("To receive a receipt by email, press 1.");
    expect(h.sent).toEqual([]);
  });
  it("send: the receipt goes to the email on file with no question; no email on file still asks", async () => {
    await saveSetting("receiptKnownEmail" as never, "send" as never);
    const x = await call("receipt-email", "o=77");
    expect(x).not.toContain("To receive a receipt by email");
    expect(redirect(x)).toBe("promo-consent");
    expect(h.sent).toEqual(["c@example.com"]);
    h.email = null;
    expect(await call("receipt-email", "o=77")).toContain("To receive a receipt by email, press 1.");
    await saveSetting("receiptKnownEmail" as never, "ask" as never);
  });
});
