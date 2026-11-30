/*
 * Deep check Nov 30 11:58 B30 (phone, claimed by claude/bold-ride-b340xq; no live effect today): A17 fixed the keypad
 * date just after New Year (1230 on Jan 2 = last week, "already passed"), but the spoken forms ("December thirtieth",
 * "12/30") still said "too far ahead". Now every month-and-day without a year follows one rule. The live phone takes
 * the date by keypad only, so the simulated call checks that the keypad step says the same as before. No words changed.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({
  session: { callSid: "CAb30", fromNumber: "+18455550330", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
}));
vi.mock("@/lib/db", async () => { const { createMemoryDb } = await import("./helpers/memory-db"); const m = await createMemoryDb(); return { db: m.db, schema: m.schema }; });
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session, getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { parseDigitsDate, parseSpokenDate } from "@/lib/ivr/parse";
import { redirect, said } from "./helpers/phone-check-common";

const JAN2 = "2027-01-02";
describe("B30: spoken dates just after New Year", () => {
  it("'December thirtieth' and '12/30' on Jan 2, 2027 are last week: already passed, as the keypad says", () => {
    for (const s of ["december thirtieth", "December 30th", "the 30th of December", "12/30"]) expect(parseSpokenDate(s, JAN2), s).toEqual({ ok: false, reason: "past" });
    expect(parseDigitsDate("1230", JAN2)).toEqual({ ok: false, reason: "past" });
  });
  it("the same rules as the keypad: dates ahead, a written year, a bad month, a date ten days ago (Nov 20 rule)", () => {
    expect(parseSpokenDate("january fifth", JAN2)).toEqual({ ok: true, date: "2027-01-05" });
    expect(parseSpokenDate("3/1", JAN2)).toEqual({ ok: true, date: "2027-03-01" });
    expect(parseSpokenDate("december 30 2027", JAN2)).toMatchObject({ ok: false, reason: "too_far" });
    expect(parseSpokenDate("13/5", JAN2)).toEqual({ ok: false, reason: "invalid" });
    expect(parseSpokenDate("november 20", "2026-11-30")).toEqual({ ok: false, reason: "past" }); // ten days ago
    expect(parseSpokenDate("december 8", "2026-11-30")).toEqual({ ok: true, date: "2026-12-08" });
    expect(parseDigitsDate("1208", "2026-11-30")).toEqual({ ok: true, date: "2026-12-08" });
  });
});

describe("B30: simulated call on Jan 2, 2027 at the booking date step (keypad)", () => {
  const was = process.env.HUP_CALENDAR_NOW;
  beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2027-01-02T16:00:00Z")); });
  afterAll(() => { vi.useRealTimers(); if (was === undefined) delete process.env.HUP_CALENDAR_NOW; else process.env.HUP_CALENDAR_NOW = was; });
  const call = (action: string, body: Record<string, string> = {}, q = "") =>
    handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAb30", ...body }, callSid: "CAb30", from: "+18455550330" });

  it("1230: 'already passed', back to the date step; 1230# the same; star goes back", async () => {
    for (const d of ["1230", "1230#"]) {
      const xml = await call("date-heard", { Digits: d });
      expect(said(xml).join(" ")).toContain(PROMPTS.date_past.text.slice(0, 20));
      expect(said(xml).join(" ")).not.toContain(PROMPTS.date_too_far.text.slice(0, 20));
      expect(redirect(xml)).toMatch(/^date/);
    }
    expect(redirect(await call("date-heard", { Digits: "*" }))).toMatch(/^book/);
  });
});
