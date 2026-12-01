import { describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A item 14: texts only go to a real North American caller ID (+1, 10 digits). A hidden caller ID
   (Twilio sends +266696687 for "anonymous") or a foreign number is never texted: "this number" asks the caller to type a
   number instead. Simulated calls. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAcid", fromNumber: "+266696687", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  sent: [] as { to: string }[],
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: { data?: Record<string, unknown> } & Record<string, unknown>) => {
    const { data, ...rest } = patch;
    Object.assign(h.session, rest);
    if (data) h.session.data = { ...h.session.data, ...data };
  },
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async (to: string) => (h.sent.push({ to }), { sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({ messages: { create: async (p: { to: string }) => (h.sent.push(p), { sid: `SM${h.sent.length}`, status: "queued" }) } }),
}));

import { handleVoice } from "@/lib/ivr/flow";
import { usPhone } from "@/lib/phone";

process.env.PUBLIC_BASE_URL = "https://hupup.example";
const call = (from: string, action: string, body: Record<string, string> = {}, query = "") => {
  h.session.fromNumber = from;
  return handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAcid", ...body }, callSid: "CAcid", from });
};
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

describe("Hotline A item 14: no texts to a hidden or foreign caller ID", () => {
  it("usPhone: only +1 and 10 digits", () => {
    expect(usPhone("+18455550123")).toBe("+18455550123");
    expect(usPhone("8455550123")).toBe("+18455550123");
    expect(usPhone("+266696687")).toBeNull(); // Twilio's hidden caller ID
    expect(usPhone("+442071234567")).toBeNull(); // foreign
    expect(usPhone("+18455550")).toBeNull();
    expect(usPhone("+11234567890")).toBeNull(); // area code cannot start with 1
    expect(usPhone("anonymous")).toBeNull();
  });
  for (const from of ["+266696687", "+442071234567"]) {
    it(`${from}: key 8 'this number' asks to type a number, nothing is texted`, async () => {
      h.sent = [];
      expect(redirect(await call(from, "tx-which-choice", { Digits: "1" }, "p=cat"))).toBe("tx-enter?p=cat");
      expect(h.sent).toHaveLength(0);
    });
    it(`${from}: checkout's phone step asks to type the number (never 'ending in' the hidden ID)`, async () => {
      expect(redirect(await call(from, "phone"))).toBe("phone-enter");
      expect(redirect(await call(from, "phone-choice", { Digits: "1" }))).toBe("phone-enter");
    });
  }
  it("a US caller ID still uses this number", async () => {
    h.sent = [];
    const xml = await call("+18455550123", "phone");
    expect(xml).toContain("phone-choice");
  });
});
