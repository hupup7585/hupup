import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * PH-21 (Dec 2, 2026): words that do not match what the phone does. Defaults today.
 * database; nothing is dialed for real.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAmm", fromNumber: "+18455550199", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  open: true,
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, patch, patch.data ? { data: { ...h.session.data, ...patch.data } } : {}), // merges data like the real session
}));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false })); // ringing rules: weekday (Phone Menu v3)
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => (globalThis as { __ov?: object }).__ov ?? {} }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => h.open, lateHoursToday: () => null }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => h.open })); // each line's hours follow the test's open/closed (Hours page, Nov 25, 2026)
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";
import { db, schema } from "@/lib/db";

const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAmm", ...body }, callSid: "CAmm", from: "+18455550199" });
const press = (d: string) => call("menu-choice", { Digits: d });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const MISSED = "Sorry, we missed your call, our team is busy helping others right now. Please leave a message after the tone and someone will get back to you shortly. Thank you and have a wonderful day!";


import { PROMPTS } from "@/lib/ivr/prompts";
const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");

beforeEach(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  h.open = true;
  (globalThis as { __ov?: object }).__ov = {};
  await set("wentWrongMode", "today");
  await set("vmAfterHoursLine", "today");
  await set("phoneUnknownStepAction", "menu");
});

describe("PH-21: went_wrong", () => {
  it("default: an unknown step says went_wrong and goes to the main menu (words match)", async () => {
    const x = await call("no-such-step");
    expect(said(x)).toBe(PROMPTS.went_wrong.text);
    expect(redirect(x)).toBe("menu");
  });
  it("error action hang up: today plays it as is; menu goes to the menu; plain plays the plain line once approved", async () => {
    await set("phoneUnknownStepAction", "hangup");
    let x = await call("no-such-step");
    expect(said(x)).toBe(PROMPTS.went_wrong.text);
    expect(x).toContain("<Hangup/>");
    await set("wentWrongMode", "menu");
    x = await call("no-such-step");
    expect(redirect(x)).toBe("menu?er=1");
    await set("wentWrongMode", "plain");
    expect(said(await call("no-such-step"))).toBe(PROMPTS.went_wrong.text); // waiting for approval
    (globalThis as { __ov?: object }).__ov = { went_wrong_plain: { text: "Sorry, something went wrong.", approvedAt: new Date() } };
    x = await call("no-such-step");
    expect(said(x)).toBe("Sorry, something went wrong.");
    expect(x).toContain("<Hangup/>");
  });
});

describe("PH-21: the Terms notice says pound only once approved (the Terms step is off on live)", () => {
  it("both lines exist; the pound one is a draft", () => {
    expect(PROMPTS.terms_notice.text).toContain("press #");
    expect(PROMPTS.terms_notice_pound.pending).toBe(true);
    expect(PROMPTS.terms_notice_pound.text).not.toContain("#");
  });
});

describe("PH-21: after-hours greeting", () => {
  it("today: the after-hours greeting; closed: the closed greeting; after_hours: always the after-hours one", async () => {
    h.open = false;
    expect(said(await call("voicemail", {}, "x=4"))).toContain(PROMPTS.vm_after_hours.text.slice(0, 60));
    await set("vmAfterHoursLine", "closed");
    expect(said(await call("voicemail", {}, "x=4"))).toContain(PROMPTS.vm_closed.text.slice(0, 60));
    await set("vmAfterHoursLine", "after_hours");
    expect(said(await call("voicemail", {}, "x=4"))).toContain(PROMPTS.vm_after_hours.text.slice(0, 60));
  });
});
