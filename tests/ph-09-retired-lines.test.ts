import { beforeEach, describe, expect, it, vi } from "vitest";

/* PH-09 (Dec 2, 2026): lines retired by the Owner, and key 2 ringing the instructions line. */
const h = vi.hoisted(() => ({ session: { callSid: "CAph09", fromNumber: "+18455550909", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "carted" } }));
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
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => (globalThis as { __ov?: object }).__ov ?? {} }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";
const call = (action: string, body: Record<string, string> = {}, query = "") =>
  handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAph09", ...body }, callSid: "CAph09", from: "+18455550909" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]);
import { PROMPTS } from "@/lib/ivr/prompts";
import { lineStatus, retiredSlots, RETIRABLE_SLOTS } from "@/lib/prompt-status";
import { configDefs } from "@/lib/config-registry";
import { SETTING_DEFAULTS } from "@/lib/settings";

const ok = (k: string) => ({ [k]: { text: null, approvedAt: new Date() } });
beforeEach(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  (globalThis as { __ov?: object }).__ov = {};
  await saveSetting("retiredSlots" as never, "" as never);
  await saveSetting("ringLine2Visible" as never, false as never);
});

describe("PH-09: lines retired by the Owner", () => {
  it("defaults: none retired, line 2 not rung", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).retiredSlots).toBe("");
    expect((SETTING_DEFAULTS as Record<string, unknown>).ringLine2Visible).toBe(false);
    for (const k of RETIRABLE_SLOTS) expect(k in PROMPTS, k).toBe(true);
  });
  it("only the listed lines can be retired; the rule says so", () => {
    expect([...retiredSlots({ retiredSlots: "fri_only, greeting street_none" })]).toEqual(["fri_only", "street_none"]);
    const rule = configDefs().find((d) => d.key === "retiredSlots")!.rule!;
    expect(rule("fri_only street_none")).toBeNull();
    expect(rule("greeting")).toMatch(/Not a line that can be retired/);
  });
  it("a retired line shows Not used, even once approved", () => {
    expect(lineStatus("fri_only", {}, new Set(["fri_only"])).status).toBe("Not used");
    expect(lineStatus("fri_only", ok("fri_only") as never, new Set(["fri_only"])).status).toBe("Not used");
    expect(lineStatus("fri_only", ok("fri_only") as never).status).not.toBe("Not used");
  });
  it("key 2: instructions waiting ring customer service (today); with the switch on, the instructions line", async () => {
    expect(redirect(await call("attraction", {}, "m=i&t=1"))).toBe("ring?k=4");
    await saveSetting("ringLine2Visible" as never, true as never);
    expect(redirect(await call("attraction", {}, "m=i&t=1"))).toBe("ring?k=2");
  });
  it("approved instructions play; once retired they never play (customer service instead)", async () => {
    (globalThis as { __ov?: object }).__ov = { ...ok("instr_balloons") };
    const live = await call("attraction", {}, "m=i&t=1");
    expect(said(live).join(" ")).toContain(PROMPTS.instr_balloons.text.slice(0, 30));
    await saveSetting("retiredSlots" as never, "instr_balloons" as never);
    const r = await call("attraction", {}, "m=i&t=1");
    expect(said(r).join(" ")).not.toContain(PROMPTS.instr_balloons.text.slice(0, 30));
    expect(redirect(r)).toBe("ring?k=4");
  });
});
