import { afterAll, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A item 24: an after-hours ring window that crosses midnight (8 PM to 2 AM) never rang, because no
   moment is both after 8 PM and before 2 AM. It now rings from 8 PM to midnight and from midnight to 2 AM. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAnight", fromNumber: "+18455550624", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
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
// the office and the line's own hours are closed: only the after-hours window decides
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => false, effectiveLine: () => ({ on: true, schedule: {} }) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => false }));

import { lineRingsNow } from "@/lib/ivr/routing";
import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";

const s = { ringAfterHours5: true, ringAfterFrom5: "20:00", ringAfterTo5: "02:00" };
const cal = { officeOpen: false, shabbosOrYomTov: false, candleLighting: null };
// Tue Jan 12 / Wed Jan 13, 2027 (Eastern = UTC-5)
const at = (iso: string) => new Date(iso);

afterAll(() => void vi.useRealTimers());

describe("Hotline A item 24: an overnight ring window", () => {
  it("8 PM to 2 AM rings at 9 PM and 1 AM, not at 3 AM or 7 PM", () => {
    expect(lineRingsNow("5", at("2027-01-13T02:00:00Z"), s, cal)).toBe(true); // Tue 9:00 PM
    expect(lineRingsNow("5", at("2027-01-13T06:00:00Z"), s, cal)).toBe(true); // Wed 1:00 AM
    expect(lineRingsNow("5", at("2027-01-13T08:00:00Z"), s, cal)).toBe(false); // Wed 3:00 AM
    expect(lineRingsNow("5", at("2027-01-13T00:00:00Z"), s, cal)).toBe(false); // Tue 7:00 PM
  });
  it("a same-day window is unchanged (8 AM to 10:30 PM)", () => {
    const day = { ringAfterHours5: true, ringAfterFrom5: "08:00", ringAfterTo5: "22:30" };
    expect(lineRingsNow("5", at("2027-01-12T15:00:00Z"), day, cal)).toBe(true); // 10 AM
    expect(lineRingsNow("5", at("2027-01-13T04:00:00Z"), day, cal)).toBe(false); // 11 PM
  });
  it("Shabbes still never rings, even inside the window", () => {
    expect(lineRingsNow("5", at("2027-01-13T06:00:00Z"), s, { ...cal, shabbosOrYomTov: true })).toBe(false);
  });
  it("simulated call at 1 AM: the line rings (a Dial), not the voicemail", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    await saveSetting("ringTargets5" as never, "Night | +18455550105 | 20" as never);
    await saveSetting("ringAfterHours5" as never, true as never);
    await saveSetting("ringAfterFrom5" as never, "20:00" as never);
    await saveSetting("ringAfterTo5" as never, "02:00" as never);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at("2027-01-13T06:00:00Z")); // Wed 1:00 AM
    const xml = await handleVoice({ action: "ring", query: new URLSearchParams("k=5"), body: { CallSid: "CAnight" }, callSid: "CAnight", from: "+18455550624" });
    expect(xml).toContain("<Dial");
    expect(xml).toContain("+18455550105");
  });
});
