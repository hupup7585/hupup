import { beforeEach, describe, expect, it, vi } from "vitest";

/* New plan item 36 (Abraham, Dec 2, 2026), Campaigns: the yearly limit (never above the SMS Terms), the sending
   hours (never wider than 8 AM - 9 PM), and the JOIN invitation switch (off, as today). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";
import { PROMOS_PER_YEAR } from "@/lib/sms-consent-copy";
import { currentPromoHours, inRecipientPromoHours, setPromoHours } from "@/lib/area-code-tz";
import { refreshSmsCalendar } from "@/lib/sms";
import { joinInviteOnNow, sendJoinInvites } from "@/lib/join-invite";
import { publishNow } from "@/lib/setting-publish";

beforeEach(async () => {
  for (const k of ["promoStartHour", "promoEndHour", "joinInviteOn", "promosPerYear"]) await db.delete(schema.appSettings).where(eq(schema.appSettings.key, k));
  clearSettingsCache();
  setPromoHours(8, 21);
});

describe("today's values by default (R5)", () => {
  it("8 AM to 9 PM, the SMS Terms' yearly number, JOIN invitation off", async () => {
    expect([SETTING_DEFAULTS.promoStartHour, SETTING_DEFAULTS.promoEndHour, SETTING_DEFAULTS.joinInviteOn]).toEqual(["8", "21", false]);
    await refreshSmsCalendar(true);
    expect(currentPromoHours()).toEqual({ start: 8, end: 21 });
    expect(await joinInviteOnNow()).toBe(false);
    expect(await sendJoinInvites(new Date())).toEqual({ on: false, sent: 0, skipped: 0 });
  });
});

describe("the yearly limit keeps the Nov 26 range (1 to 12, decided; deep check V32 Nov 29)", () => {
  it("the check allows 1 to 12, and the page says the Terms say 5", () => {
    const d = configDef("promosPerYear")!;
    expect(d.max).toBe(12);
    expect(validateConfig(d, "13")).toMatchObject({ ok: false });
    expect(validateConfig(d, "3")).toMatchObject({ ok: true });
    expect(readFileSync("src/app/admin/(app)/campaigns/page.tsx", "utf8")).toContain("a higher limit also needs the Terms changed first");
  });
  it("a number above 12 saved some other way is not used", async () => {
    await db.insert(schema.appSettings).values({ key: "promosPerYear", value: "20" as never });
    clearSettingsCache();
    expect(await (await import("@/lib/promo-limit")).promosPerYear()).toBe(PROMOS_PER_YEAR);
  });
});

describe("sending hours: narrower only", () => {
  it("a later start and an earlier end are used; wider or crossed hours fall back to 8 AM - 9 PM", async () => {
    const ny = (h: number) => new Date(Date.UTC(2026, 11, 2, h + 5, 30)); // New York 30 minutes past hour h (EST)
    await publishNow("promoStartHour", "10", null, "test");
    await publishNow("promoEndHour", "18", null, "test");
    clearSettingsCache();
    await refreshSmsCalendar(true);
    expect(currentPromoHours()).toEqual({ start: 10, end: 18 });
    expect(inRecipientPromoHours("+18455550100", ny(9), "America/New_York")).toBe(false);
    expect(inRecipientPromoHours("+18455550100", ny(10), "America/New_York")).toBe(true);
    expect(inRecipientPromoHours("+18455550100", ny(18), "America/New_York")).toBe(false);
    setPromoHours(6, 23);
    expect(currentPromoHours()).toEqual({ start: 8, end: 21 });
    setPromoHours(15, 12);
    expect(currentPromoHours()).toEqual({ start: 8, end: 21 });
    expect(validateConfig(configDef("promoStartHour")!, "7")).toMatchObject({ ok: false });
    expect(validateConfig(configDef("promoEndHour")!, "22")).toMatchObject({ ok: false });
  });
});

describe("crossed hours are refused on every page (Dec 2 audit)", () => {
  it("a start at or after the stop hour is not saved, so sending never falls back to the wider 8 AM - 9 PM", async () => {
    await publishNow("promoEndHour", "18", null, "test");
    await expect(publishNow("promoStartHour", "18", null, "All settings")).rejects.toThrow(/before the stop hour/);
    await publishNow("promoStartHour", "10", null, "test");
    await expect(publishNow("promoEndHour", "9", null, "All settings")).rejects.toThrow(/before the stop hour/);
    clearSettingsCache();
    await refreshSmsCalendar(true);
    expect(currentPromoHours()).toEqual({ start: 10, end: 18 });
  });
});

describe("the compliance report (Dec 2 audit)", () => {
  it("judges past promo texts by the legal 8 AM - 9 PM window, not the Owner's narrower hours", async () => {
    const { findComplianceIssues } = await import("@/lib/compliance");
    const at = (h: number) => new Date(Date.UTC(2026, 11, 2, h + 5, 30));
    const msg = (id: number, h: number) => ({ id, contactPhone: "+18455550100", body: "x", kind: "marketing", event: null, status: "sent", customerId: 1, createdAt: at(h) });
    setPromoHours(10, 18);
    const found = findComplianceIssues({ messages: [msg(1, 9), msg(2, 7)], consents: [], customers: [{ id: 1, timeZone: "America/New_York" }] }).filter((f) => f.check === "promo_quiet_hours");
    expect(found.map((f) => f.messageId)).toEqual([2]);
    expect(inRecipientPromoHours("+18455550100", at(9), "America/New_York")).toBe(false); // sending still waits for 10 AM
  });
});

describe("JOIN invitation switch", () => {
  it("on in Admin turns the daily invitations on; off stops them", async () => {
    await saveSetting("joinInviteOn", true, null, "test");
    clearSettingsCache();
    expect(await joinInviteOnNow()).toBe(true);
    expect((await sendJoinInvites(new Date())).on).toBe(true);
    await saveSetting("joinInviteOn", false, null, "test");
    clearSettingsCache();
    expect((await sendJoinInvites(new Date())).on).toBe(false);
  });
  it("Campaigns has the switch, the limits and Undo, Owner only", () => {
    const page = readFileSync("src/app/admin/(app)/campaigns/page.tsx", "utf8");
    expect(page).toContain('<Segmented name="joinInviteOn"');
    expect(page).toContain("data-promo-rules");
    const a = readFileSync("src/app/admin/(app)/campaigns/actions.ts", "utf8");
    for (const fn of ["saveJoinInviteOnAction", "savePromoRuleAction", "undoPromoRuleAction"]) expect(a).toMatch(new RegExp(`export async function ${fn}\\(form: FormData\\) \\{\\n  const s = await requireOwner\\("[^"]+"\\);`));
  });
});
