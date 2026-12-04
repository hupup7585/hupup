import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Phone idea #15, test call mode (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off): the Owner's test numbers walk
 * every path with no order, no charge and no alerts or texts. Simulated calls through handleVoice and handleCallStatus.
 */
const h = vi.hoisted(() => ({ sms: [] as string[], alerts: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async (_to: string, body: string) => (h.sms.push(body), { sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/owner-alerts", async (orig) => ({ ...(await orig<typeof import("@/lib/owner-alerts")>()), alertMissedCall: async () => void h.alerts++ }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));

import { db, schema } from "@/lib/db";
import { handleCallStatus, handleVoice } from "@/lib/ivr/flow";
import { getSession } from "@/lib/ivr/session";
import { PROMPTS } from "@/lib/ivr/prompts";
import { clearSettingsCache, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { isTestCall, TEST_CALL_LINES } from "@/lib/ivr/test-call";
import { callAnalytics } from "@/lib/call-analytics";

const TEST = "+18455550715";
const call = (sid: string, from: string, action: string, q: Record<string, string> = {}) => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid }, callSid: sid, from });
const set = async (k: string, v: string) => {
  await saveSetting(k as never, v as never, null);
  clearSettingsCache?.();
};

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.ADMIN_PHONE = "+18455550001";
  await set("phoneTestCallNumbers", "(845) 555-0715");
});

describe("idea #15: test call mode", () => {
  it("is off; ring as usual; no line at the start; no numbers; its lines are drafts", () => {
    expect(SETTING_DEFAULTS.phoneTestCallMode).toBe("off");
    expect(SETTING_DEFAULTS.phoneTestCallRing).toBe("ring");
    expect(SETTING_DEFAULTS.phoneTestCallAnnounce).toBe("off");
    expect(SETTING_DEFAULTS.phoneTestCallNumbers).toBe("");
    for (const k of TEST_CALL_LINES) expect((PROMPTS[k] as { pending?: boolean }).pending).toBe(true);
  });

  it("only a listed number, only when on", () => {
    expect(isTestCall({ phoneTestCallMode: "on", phoneTestCallNumbers: "845-555-0715" }, TEST)).toBe(true);
    expect(isTestCall({ phoneTestCallMode: "on", phoneTestCallNumbers: "845-555-0715" }, "+18455550000")).toBe(false);
    expect(isTestCall({ phoneTestCallMode: "off", phoneTestCallNumbers: "845-555-0715" }, TEST)).toBe(false);
    expect(isTestCall({ phoneTestCallMode: "on", phoneTestCallNumbers: "845-555-0715" }, "anonymous")).toBe(false);
  });

  it("simulated call, off: the test number is a normal call", async () => {
    await call("CAt1", TEST, "incoming");
    expect((await getSession("CAt1"))?.data.testCall).toBeUndefined();
  });

  it("simulated call, on: marked test; the start line; checkout places no order; ringing skipped", async () => {
    await set("phoneTestCallMode", "on");
    await set("phoneTestCallAnnounce", "start");
    await set("phoneTestCallRing", "skip");
    const start = await call("CAt2", TEST, "incoming");
    expect((await getSession("CAt2"))?.data.testCall).toBe(true);
    expect(start).toContain(PROMPTS.test_call_start.text);
    const before = (await db.select({ id: schema.orders.id }).from(schema.orders)).length;
    const fin = await call("CAt2", TEST, "finalize");
    expect(fin).toContain(PROMPTS.test_call_no_order.text);
    expect(fin).toMatch(/\/api\/voice\/menu<\/Redirect>/);
    expect((await db.select({ id: schema.orders.id }).from(schema.orders)).length).toBe(before);
    const ring = await call("CAt2", TEST, "ring", { k: "4" });
    expect(ring).toContain("Test call: this would ring line 4.");
    expect(ring).not.toContain("<Dial");
    expect(ring).not.toContain("<Enqueue");
  });

  it("simulated call, on: other callers are unchanged", async () => {
    await call("CAt3", "+18455550000", "incoming");
    expect((await getSession("CAt3"))?.data.testCall).toBeUndefined();
    expect(await call("CAt3", "+18455550000", "finalize")).not.toContain(PROMPTS.test_call_no_order.text);
  });

  it("simulated call end: no missed-call alert and no call summary for a test call", async () => {
    await set("phoneCallSummary", "text");
    h.sms = [];
    h.alerts = 0;
    await call("CAt4", TEST, "incoming");
    await handleCallStatus("CAt4", "completed");
    expect(h.alerts).toBe(0);
    expect(h.sms.filter((b) => b.includes("call:"))).toEqual([]);
    await set("phoneCallSummary", "off");
    await set("phoneTestCallMode", "off");
    await set("phoneTestCallAnnounce", "off");
    await set("phoneTestCallRing", "ring");
  });

  it("idea #14 call stats (already built) leave test calls out", async () => {
    const all = (await db.select({ sid: schema.callSessions.callSid, data: schema.callSessions.data }).from(schema.callSessions));
    const real = all.filter((r) => !(r.data as { testCall?: boolean }).testCall).length;
    expect(all.length).toBeGreaterThan(real); // there are test calls in the table
    expect((await callAnalytics(30, new Date(Date.now() + 60_000))).total).toBe(real);
  });
});
