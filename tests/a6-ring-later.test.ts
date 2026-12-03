import { beforeEach, describe, expect, it, vi } from "vitest";

/* A6 (Complete Rental System checklist p.23, ring delays): ring mode "staggered" rings later phones later. A choice in Admin; today's modes stay the default. Simulated calls, nothing dialed. */
const h = vi.hoisted(() => ({
  session: { callSid: "CArt1", fromNumber: "+18455550199", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
  ensured: [] as string[],
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async (sid: string) => (h.ensured.push(sid), h.session),
  getSession: async (sid: string) => (sid === "CArt1" ? h.session : null),
  updateSession: async (_sid: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, patch, patch.data ? { data: { ...h.session.data, ...patch.data } } : {}), // merges data like the real session
}));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false })); // ringing rules: weekday (Phone Menu v3)
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true })); // each line rings in these tests at any hour (Hours page, Nov 25, 2026)
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";
import { readFileSync } from "node:fs";
import { RING_MODE_STAGGERED, ringStepPhones, ringStepsPerRound } from "@/lib/ivr/routing";
import { SETTING_DEFAULTS } from "@/lib/settings";

const call = (action: string, body: Record<string, string> = {}, query = "", sid = "CArt1") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: sid, ...body }, callSid: sid, from: body.From ?? "+18455550199" });
const TARGETS = "Abraham | (845) 555-0177 | 20\nOffice | 845-555-0100 | 15\nYossi | +1 845 555 0111 | 10";
const numbers = (xml: string) => [...xml.matchAll(/>(\+1\d{10})<\/Number>/g)].map((m) => m[1]);

beforeEach(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await saveSetting("operatorTargets", TARGETS);
  await saveSetting("operatorMode", "sequential");
  await saveSetting("operatorAcceptPrompt", true);
  await saveSetting("ringAttempts0", "3");
});

describe("A6: ring later phones later", () => {
  it("not the default: every line starts one after another (today)", () => {
    for (const k of ["2", "4", "5", "6", "8"]) expect((SETTING_DEFAULTS as Record<string, unknown>)[`ringMode${k}`] ?? "sequential").not.toBe(RING_MODE_STAGGERED);
    expect(SETTING_DEFAULTS.operatorMode).not.toBe(RING_MODE_STAGGERED);
  });

  it("the steps: one phone, then two together, then three; one after another and all at once are unchanged", () => {
    const t = ["a", "b", "c"];
    expect([0, 1, 2, 3].map((i) => ringStepPhones(RING_MODE_STAGGERED, t, i))).toEqual([["a"], ["a", "b"], ["a", "b", "c"], ["a"]]);
    expect([0, 1, 2].map((i) => ringStepPhones("sequential", t, i))).toEqual([["a"], ["b"], ["c"]]);
    expect(ringStepPhones("simultaneous", t, 1)).toEqual(t);
    expect(ringStepsPerRound(RING_MODE_STAGGERED, 3)).toBe(3);
    expect(ringStepsPerRound("simultaneous", 3)).toBe(1);
    expect(ringStepPhones(RING_MODE_STAGGERED, Array.from({ length: 14 }, (_, i) => i), 13)).toHaveLength(10); // 10 at once at most
  });

  it("simulated call: Abraham rings first, the Office joins, then Yossi; then round 2; then the voicemail", async () => {
    await saveSetting("operatorMode", RING_MODE_STAGGERED);
    const s0 = await call("ring", {}, "k=0");
    expect(numbers(s0)).toEqual(["+18455550177"]);
    expect(s0).toMatch(/timeout="20"[^>]*operator-done\?i=0&amp;k=0/);
    const s1 = await call("operator-done", { DialCallStatus: "no-answer" }, "i=0&k=0");
    expect(numbers(s1)).toEqual(["+18455550177", "+18455550100"]);
    const s2 = await call("operator-done", { DialCallStatus: "no-answer" }, "i=1&k=0");
    expect(numbers(s2)).toEqual(["+18455550177", "+18455550100", "+18455550111"]);
    expect(numbers(await call("operator-done", { DialCallStatus: "no-answer" }, "i=2&k=0"))).toEqual(["+18455550177"]); // round 2
    expect(await call("operator-done", { DialCallStatus: "no-answer" }, "i=8&k=0")).toContain("/api/voice/voicemail?x=0");
  });

  it("Admin: the choice is on Phone settings and is saved", () => {
    expect(readFileSync("src/app/admin/(app)/settings/RoutingForm.tsx", "utf8")).toContain('value="staggered"');
    expect(readFileSync("src/app/admin/(app)/settings/routing-actions.ts", "utf8")).toContain('modeIn === "staggered"');
  });
});
