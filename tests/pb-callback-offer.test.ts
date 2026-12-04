import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * P-B (Hark for Abraham, Dec 4, 2026, 11:00 AM ET, approved): a call back instead of waiting on hold (Admin
 * "phoneCallbackOffer", Off; every line a draft). Simulated calls: the offer only after the set wait, on the chosen
 * lines, with its words approved; key 1 leaves the queue for the number steps; the calling number or a typed one read
 * back; saved in wait order on the Dashboard list; Called takes it off; paused on Shabbos.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CApb", fromNumber: "+18455550301", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "forwarded", startedAt: new Date() },
  waiting: [] as string[],
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) =>
    Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => {
  const real = await orig<typeof import("@/lib/ivr/prompts")>();
  const { CALLBACK_LINES } = await import("@/lib/callback-list");
  return { ...real, loadPromptOverrides: async () => Object.fromEntries(CALLBACK_LINES.filter((k) => !h.waiting.includes(k)).map((k) => [k, { text: null, audioUrl: null, approvedAt: new Date() }])) };
});
vi.mock("@/lib/twilio", async (orig) => ({ ...(await orig<object>()), endCall: async () => true }));

import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { CALLBACK_LINES, callbackList, callbackPaused, markCalledBack } from "@/lib/callback-list";
import { clearSettingsCache, getSettings, saveSetting } from "@/lib/settings";

const call = (action: string, body: Record<string, string> = {}, query = "", from: string | undefined = h.session.fromNumber) =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: h.session.callSid, ...body }, callSid: h.session.callSid, from });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));
const OFFER = "To get a call back instead of waiting, press 1.";

beforeEach(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  h.waiting = [];
  h.session.fromNumber = "+18455550301";
  h.session.data = { firstRingAt: Date.now() - 150_000 };
  await saveSetting("phoneCallbackOffer" as never, true as never);
  await saveSetting("phoneCallbackOfferSeconds" as never, "120" as never);
  await saveSetting("phoneCallbackLines" as never, "4" as never);
  clearSettingsCache();
});

describe("P-B: call back offer instead of hold", () => {
  it("every line is a draft, with no contractions", () => {
    for (const k of CALLBACK_LINES) {
      expect(PROMPTS[k].pending).toBe(true);
      expect(PROMPTS[k].text).not.toMatch(/\b\w+'(s|t|re|ll|ve|d|m)\b/i);
    }
  });
  it("after the set wait on customer service: the offer, with key 1 to the call back", async () => {
    const xml = await call("staff-hold", { QueueTime: "130" }, "k=4");
    expect(said(xml)).toEqual([OFFER]);
    expect(xml).toContain("cb-key?k=4");
    // not again within the minute: the music
    expect(said(await call("staff-hold", { QueueTime: "140" }, "k=4"))).not.toContain(OFFER);
  });
  it("Off (the default), before the wait, another line, or a line still waiting for words: no offer", async () => {
    expect(said(await call("staff-hold", { QueueTime: "60" }, "k=4"))).not.toContain(OFFER);
    expect(said(await call("staff-hold", { QueueTime: "130" }, "k=5"))).not.toContain(OFFER);
    h.waiting = ["cb_saved"];
    expect(said(await call("staff-hold", { QueueTime: "130" }, "k=4"))).not.toContain(OFFER);
    h.waiting = [];
    await saveSetting("phoneCallbackOffer" as never, false as never);
    clearSettingsCache();
    expect(said(await call("staff-hold", { QueueTime: "130" }, "k=4"))).not.toContain(OFFER);
  });
  it("the default is Off", async () => {
    const { SETTING_DEFAULTS } = await import("@/lib/settings");
    expect((SETTING_DEFAULTS as Record<string, unknown>).phoneCallbackOffer).toBe(false);
  });
  it("key 1 leaves the queue; the queue end goes to the number steps (never the voicemail)", async () => {
    const xml = await call("cb-key", { Digits: "1" }, "k=4");
    expect(xml).toContain("<Leave/>");
    expect(h.session.data.cbLeaving).toBe("4");
    expect(redirect(await call("staff-queue-exit", { QueueResult: "leave" }, "k=4"))).toBe("cb-which?k=4");
    // another key: the wait goes on
    h.session.data = {};
    expect(redirect(await call("cb-key", { Digits: "5" }, "k=4"))).toBe("staff-hold?k=4");
    // a queue end with no call back chosen: the voicemail, as today
    expect(redirect(await call("staff-queue-exit", { QueueResult: "leave" }, "k=4"))).toBe("voicemail?x=4");
  });
  it("the calling number: saved with the wait start, then goodbye", async () => {
    expect(said(await call("cb-which", {}, "k=4"))).toEqual([PROMPTS.cb_which.text]);
    const xml = await call("cb-which-choice", { Digits: "1" }, "k=4");
    expect(said(xml)).toEqual([PROMPTS.cb_saved.text]);
    expect(xml).toContain("<Hangup/>");
    const req = h.session.data.callbackReq as { phone: string; since: number; line: string };
    expect(req.phone).toBe("+18455550301");
    expect(req.line).toBe("4");
    expect(Date.now() - req.since).toBeGreaterThanOrEqual(150_000);
  });
  it("another number: typed, read back with the approved shared lines, confirmed", async () => {
    expect(redirect(await call("cb-which-choice", { Digits: "2" }, "k=4"))).toBe("cb-enter?k=4");
    expect(said(await call("cb-enter", {}, "k=4"))).toEqual([PROMPTS.text_enter.text]);
    expect(redirect(await call("cb-heard", { Digits: "8455550399" }, "k=4"))).toBe("cb-heard-again?k=4");
    expect(said(await call("cb-heard-again", {}, "k=4"))[0]).toMatch(/^I have .+ If that is correct, press 1/);
    expect(said(await call("cb-confirm", { Digits: "1" }, "k=4"))).toEqual([PROMPTS.cb_saved.text]);
    expect((h.session.data.callbackReq as { phone: string }).phone).toBe("+18455550399");
  });
  it("a hidden number types one; star goes back to waiting", async () => {
    h.session.fromNumber = "";
    expect(redirect(await call("cb-which", {}, "k=4", ""))).toBe("cb-enter?k=4");
    expect(redirect(await call("cb-heard", { Digits: "*" }, "k=4", ""))).toBe("ring?k=4");
  });
  it("the Dashboard list: wait order, Called takes it off", async () => {
    const now = Date.now();
    await db.execute(sql`INSERT INTO call_sessions (call_sid, data) VALUES ('CAx1', ${JSON.stringify({ callbackReq: { phone: "+18455550311", at: now, since: now - 60_000, line: "4" } })}::jsonb), ('CAx2', ${JSON.stringify({ callbackReq: { phone: "+18455550312", at: now, since: now - 300_000, line: "4" } })}::jsonb)`);
    expect((await callbackList()).map((r) => r.callSid)).toEqual(["CAx2", "CAx1"]);
    await markCalledBack("CAx2", 1);
    expect((await callbackList()).map((r) => r.callSid)).toEqual(["CAx1"]);
  });
  it("Shabbos: the call backs wait", async () => {
    const s = (await getSettings()) as unknown as Record<string, unknown>;
    expect(callbackPaused(s, new Date("2027-01-09T17:00:00Z"))).toBe(true); // Saturday noon in New York
    expect(callbackPaused(s, new Date("2027-01-11T17:00:00Z"))).toBe(false); // Monday
  });
});
