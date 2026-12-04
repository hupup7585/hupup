import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Phone idea #13, call summary to staff (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off): a short summary when
 * a call ends, by text, email or both, for the chosen calls, to the Owner or a staff list. Simulated calls.
 */
const h = vi.hoisted(() => ({ sms: [] as { to: string; body: string; opts: Record<string, unknown> }[], email: [] as { to: string; subject: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendSms: async (to: string, body: string, opts: Record<string, unknown> = {}) => (h.sms.push({ to, body, opts }), { sent: true }),
  sendEmail: async (to: string, subject: string, body: string) => (h.email.push({ to, subject, body }), { sent: true }),
}));
vi.mock("@/lib/owner-alerts", async (orig) => ({ ...(await orig<typeof import("@/lib/owner-alerts")>()), alertMissedCall: async () => undefined }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));

import { clearSettingsCache, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { summaryRecipients, summaryText, summaryWanted } from "@/lib/call-summary";
import { simulateCall } from "./helpers/call-driver";

const set = async (k: string, v: string) => {
  await saveSetting(k as never, v as never, null);
  clearSettingsCache?.();
};
const T0 = new Date("2026-12-07T19:30:00Z");

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.ADMIN_PHONE = "+18455550001";
  process.env.ADMIN_EMAIL = "owner@example.com";
});

describe("idea #13: call summary to staff", () => {
  it("is off: every call, to the Owner, empty lists", () => {
    expect(SETTING_DEFAULTS.phoneCallSummary).toBe("off");
    expect(SETTING_DEFAULTS.phoneCallSummaryWhen).toBe("all");
    expect(SETTING_DEFAULTS.phoneCallSummaryTo).toBe("owner");
    expect(SETTING_DEFAULTS.phoneCallSummaryPhones).toBe("");
    expect(SETTING_DEFAULTS.phoneCallSummaryEmails).toBe("");
  });

  it("which calls: all, booked, not booked, missed; off = none", () => {
    const on = (when: string) => ({ phoneCallSummary: "text", phoneCallSummaryWhen: when });
    expect(summaryWanted({}, { booked: true, missed: false })).toBe(false);
    expect(summaryWanted(on("all"), { booked: false, missed: false })).toBe(true);
    expect(summaryWanted(on("booked"), { booked: false, missed: false })).toBe(false);
    expect(summaryWanted(on("booked"), { booked: true, missed: false })).toBe(true);
    expect(summaryWanted(on("not_booked"), { booked: true, missed: false })).toBe(false);
    expect(summaryWanted(on("missed"), { booked: false, missed: true })).toBe(true);
    expect(summaryWanted(on("missed"), { booked: false, missed: false })).toBe(false);
  });

  it("who: the Owner, or the staff list; text, email or both", () => {
    const env = { phone: "+18455550001", email: "owner@example.com" };
    expect(summaryRecipients({ phoneCallSummary: "text" }, env)).toEqual({ phones: ["+18455550001"], emails: [] });
    expect(summaryRecipients({ phoneCallSummary: "email" }, env)).toEqual({ phones: [], emails: ["owner@example.com"] });
    expect(summaryRecipients({ phoneCallSummary: "both", phoneCallSummaryTo: "list", phoneCallSummaryPhones: "(845) 555-0002\n845-555-0002\nbad", phoneCallSummaryEmails: "a@example.com\nnot-an-email" }, env)).toEqual({ phones: ["+18455550002"], emails: ["a@example.com"] });
  });

  it("the words: number and name, time, length, keys, booked, where it ended", () => {
    const t = summaryText({ callSid: "x", from: "+18455550101", name: "Test Caller", startedAt: T0, endedAt: new Date(T0.getTime() + 185_000), menuKeys: ["1", "4"], booked: true, orderId: 123, endedAtLabel: "after booking", missed: false });
    expect(t).toBe("Hup Up Attractions call: (845) 555-0101 (Test Caller), 2:30 PM, 3 min. Keys: 1, 4. Booked: order 123. Ended at: after booking.");
    expect(summaryText({ callSid: "x", from: null, startedAt: T0, endedAt: new Date(T0.getTime() + 20_000), menuKeys: [], booked: false, orderId: null, endedAtLabel: "before any menu", missed: true })).toBe("Hup Up Attractions call: a hidden number, 2:30 PM, 20 sec. No menu key. Not booked. Ended at: before any menu.");
  });

  it("simulated call, off: nothing is sent when the call ends", async () => {
    h.sms = [];
    h.email = [];
    await simulateCall({ sid: "CAsum1", from: "+18455550131", keys: [] });
    expect(h.sms.filter((m) => m.body.includes("call:"))).toEqual([]);
    expect(h.email).toEqual([]);
  });

  it("simulated call, on (text and email, missed calls): a staff alert text and an email when the caller hangs up", async () => {
    await set("phoneCallSummary", "both");
    await set("phoneCallSummaryWhen", "missed");
    h.sms = [];
    h.email = [];
    await simulateCall({ sid: "CAsum2", from: "+18455550132", keys: [] });
    const text = h.sms.find((m) => m.body.startsWith("Hup Up Attractions call: (845) 555-0132"));
    expect(text?.to).toBe("+18455550001");
    expect(text?.opts).toMatchObject({ kind: "system", event: "owner_alert" }); // held on Shabbos like every staff alert
    expect(h.email.find((m) => m.to === "owner@example.com")?.subject).toBe("Hup Up Attractions: call summary");
    await set("phoneCallSummaryWhen", "booked");
    h.sms = [];
    await simulateCall({ sid: "CAsum3", from: "+18455550133", keys: [] });
    expect(h.sms.filter((m) => m.body.includes("call:"))).toEqual([]);
    await set("phoneCallSummary", "off");
    await set("phoneCallSummaryWhen", "all");
  });
});
