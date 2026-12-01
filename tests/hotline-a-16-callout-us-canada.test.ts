import { describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A item 16: staff call-out and call-back from voicemail dial only US and Canadian numbers. The
   Caribbean and Bermuda share +1 (876 Jamaica, 809 Dominican Republic, 284 BVI, ...): those are international calls
   (and the usual toll scam), so they are refused like a 900 number. Simulated staff call. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAcallout", fromNumber: "+18457777585", orderId: null, data: { vmaOk: 1 } as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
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
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { callOutNumber, callbackNumber } from "@/lib/vm-access";

process.env.PUBLIC_BASE_URL = "https://hupup.example";
const call = (action: string, body: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(), body: { CallSid: "CAcallout", ...body }, callSid: "CAcallout", from: "+18457777585" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

describe("Hotline A item 16: call-out and call-back only to the US and Canada", () => {
  it("US, Canada and US territories are allowed; Caribbean, Bermuda, 900 and 976 are not", () => {
    expect(callOutNumber("8455550123")).toBe("+18455550123");
    expect(callOutNumber("14165550123")).toBe("+14165550123"); // Toronto
    expect(callOutNumber("7875550123")).toBe("+17875550123"); // Puerto Rico (US)
    for (const ac of ["876", "809", "829", "849", "284", "268", "441", "473", "649", "664", "758", "767", "784", "868", "869", "242", "246", "264", "345", "721", "658"]) {
      expect(callOutNumber(`${ac}5550123`)).toBeNull();
      expect(callbackNumber(`+1${ac}5550123`)).toBeNull();
    }
    expect(callOutNumber("9005550123")).toBeNull();
    expect(callbackNumber("+18451550123")).toBeNull(); // exchange cannot start with 1
  });
  it("staff typing a Jamaica number to call out: the 'not a valid phone number' line, nothing dialed", async () => {
    const xml = await call("vma-out-dial", { Digits: "8765550123" });
    expect(xml).not.toContain("<Dial");
    expect(redirect(xml)).toBe("vma-out");
  });
  it("a US number still dials, showing the business number", async () => {
    const xml = await call("vma-out-dial", { Digits: "8455550123" });
    expect(xml).toMatch(/<Dial [^>]*callerId="\+18457777585"/);
    expect(xml).toContain("+18455550123");
  });
});
