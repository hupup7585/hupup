import { describe, expect, it, vi } from "vitest";

/* Deep check A-24 (Abraham, Dec 2, 2026, 8:40 PM ET): Business Numbers > Number Shown on Call-Backs is connected. The
   phone shows it on calls made from the voicemail menu; a new number is saved only if the Twilio account's own number
   list has it (a read-only check). Blank = (845) 777-7585, as today. Simulated staff call. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAa24", fromNumber: "+18457777585", orderId: null, data: { vmaOk: 1 } as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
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
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { twilioHasNumber } from "@/lib/business-numbers";
import { saveSetting } from "@/lib/settings";
import { saveBusinessNumbersAction } from "@/app/admin/(app)/owner-settings/business-numbers/actions";

process.env.PUBLIC_BASE_URL = "https://hupup.example";
const call = () => handleVoice({ action: "vma-out-dial", query: new URLSearchParams(), body: { CallSid: "CAa24", Digits: "8455550123" }, callSid: "CAa24", from: "+18457777585" });
const twilio = (numbers: string[], ok = true) => (async () => ({ ok, json: async () => ({ incoming_phone_numbers: numbers.map((phone_number) => ({ phone_number })) }) })) as unknown as typeof fetch;
const ENV = { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t" };

describe("A-24: the call-back number from Admin", () => {
  it("the Twilio list check", async () => {
    expect(await twilioHasNumber("+18455550000", twilio(["+18455550000"]), ENV)).toBe("yes");
    expect(await twilioHasNumber("+18455550001", twilio(["+18455550000"]), ENV)).toBe("no");
    expect(await twilioHasNumber("+18455550000", twilio([], false), ENV)).toBe("unknown");
    expect(await twilioHasNumber("+18455550000", twilio([]), {})).toBe("unknown");
  });
  it("blank (default): calls show (845) 777-7585, as today", async () => {
    expect(await call()).toMatch(/<Dial [^>]*callerId="\+18457777585"/);
  });
  it("a number not checked on Twilio is not saved; a saved one shows on the call", async () => {
    expect(await saveBusinessNumbersAction({ hotline: "", callbackCallerId: "845-555-0000", shared: [] })).toEqual({ ok: false, message: "Call-back number: Twilio's number list could not be checked just now, so it was not saved. Please try again." });
    await saveSetting("callbackCallerId" as never, "+18455550000" as never);
    expect(await call()).toMatch(/<Dial [^>]*callerId="\+18455550000"/);
    await saveSetting("callbackCallerId" as never, "" as never);
  });
});
