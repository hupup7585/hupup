/* Deep check Nov 30 06:00 A17, A18, A20, A22: small phone fixes, each proven failing on the tree before. */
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

import { parseDigitsDate } from "@/lib/ivr/parse";

describe("A17: keypad date just after New Year", () => {
  it("1230 on Jan 2, 2027 is last week: 'already passed', not 'too far ahead'", () => {
    expect(parseDigitsDate("1230", "2027-01-02")).toEqual({ ok: false, reason: "past" });
    expect(parseDigitsDate("0105", "2027-01-02")).toMatchObject({ ok: true, date: "2027-01-05" });
    expect(parseDigitsDate("0301", "2027-01-02")).toMatchObject({ ok: true, date: "2027-03-01" });
  });
});

describe("A18: enter the address again after a directory pick", () => {
  it("the old pick's area and address are cleared", async () => {
    resetSession();
    Object.assign(h.session.data, { house: "40", street: "Clove Road", zip: "10950", town: "Monroe", address: "40 Clove Road, Monroe, NY 10950", dirArea: "Blooming Grove", dirPick: "40 Clove Road" });
    await call("addr-readback-choice", { Digits: "2" });
    expect(h.session.data.dirArea).toBeUndefined();
    expect(h.session.data.dirPick).toBeUndefined();
  });
});

describe("A20: a wrong key in the cart keeps the 'free that date' filter", () => {
  it("cart-choice 7 with c and f goes back to the cart with both", async () => {
    resetSession();
    const to = redirect(await call("cart-choice", { Digits: "7" }, "c=3&f=2026-12-08")) ?? "";
    expect(to).toMatch(/^cart\?/);
    expect(to).toContain("f=2026-12-08");
  });
});

describe("A22: star on 'enter a different phone number'", () => {
  it("goes one step back instead of 'that number is not valid'", async () => {
    resetSession();
    const xml = await call("phone-heard", { Digits: "*" });
    expect(redirect(xml)).toMatch(/^phone(\?|$)/);
  });
});
