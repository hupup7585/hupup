/* Deep check Nov 30 06:00 A21 (speech to text for the catalog email, preview only): saying nothing went back to the
   question with no count, over and over. Now it is a no-key (the system-wide rule), which ends the call after a minute. */
import { beforeAll, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({
  session: { callSid: "CAx", fromNumber: "+18455550302", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
}));
vi.mock("@/lib/db", async () => { const { createMemoryDb } = await import("./helpers/memory-db"); const m = await createMemoryDb(); return { db: m.db, schema: m.schema }; });
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session, getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { redirect, said, gatherAction } from "./helpers/phone-check-common";
const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAx", ...body }, callSid: "CAx", from: "+18455550302" });
const resetSession = () => Object.assign(h.session, { orderId: null, data: {}, outcome: "browsing", startedAt: new Date() });

describe("A21: silence on the catalog email speech step", () => {
  it("nothing said: the no-key rule, not straight back to the question", async () => {
    resetSession();
    const to = redirect(await call("catalog-said", {}, "part=local&empty=1")) ?? "";
    expect(to).toMatch(/^idle\?/);
  });
  it("silence for over a minute: the goodbye line and the call ends", async () => {
    resetSession();
    const xml = await call("catalog-said", {}, `part=local&empty=1&nk=${Date.now() - 5 * 60_000}`);
    const idle = redirect(xml) ?? "";
    const end = await call("idle", {}, idle.split("?")[1] ?? "");
    expect(end).toContain("<Hangup");
  });
  it("something said still goes on to the read-back", async () => {
    resetSession();
    const to = redirect(await call("catalog-said", { SpeechResult: "y o s s i" }, "part=local")) ?? "";
    expect(to).toMatch(/^catalog-got/);
  });
});
