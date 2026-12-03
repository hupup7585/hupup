import { beforeEach, describe, expect, it, vi } from "vitest";

/* New plan item 35 (Abraham, Dec 2, 2026): Messages and triggers > Text rules. Today's values by default (R5); the
   STOP-line gap, the HELP words, extra keywords and the catalog limit can be changed; STOP and the sign-up words are
   locked (R7). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { and, eq } from "drizzle-orm";
import { SETTING_DEFAULTS, clearSettingsCache } from "@/lib/settings";
import { checkExtraWords, checkHelpText, extraKeywords, orderStopGapDays } from "@/lib/text-rules";
import { HELP_EMAIL, HELP_REPLY, detectKeywordDetail, handleInboundSms } from "@/lib/sms-inbound";
import { needsOrderStopLine } from "@/lib/sms";
import { configDef, validateConfig } from "@/lib/config-registry";
import { publishNow } from "@/lib/setting-publish";

const KEYS = ["orderStopGapDays", "helpReplyText", "extraStopWords", "extraHelpWords", "extraNopromoWords"];
beforeEach(async () => {
  for (const k of KEYS) await db.delete(schema.appSettings).where(eq(schema.appSettings.key, k));
  clearSettingsCache();
});

describe("today's values by default (R5)", () => {
  it("30 days, today's HELP reply, no extra words", async () => {
    expect(SETTING_DEFAULTS.orderStopGapDays).toBe("30");
    expect(await orderStopGapDays()).toBe(30);
    expect(await extraKeywords()).toEqual({ stop: [], help: [], nopromo: [] });
    expect(detectKeywordDetail("QUITTEXTS", true, await extraKeywords())).toEqual({ keyword: null, exact: false });
  });
});

describe("checks", () => {
  it("extra words: one word of letters, never a built-in or sign-up word, never twice", () => {
    expect(checkExtraWords("BASTA\nGENUG")).toBeNull();
    expect(checkExtraWords("YES")).toMatch(/already a keyword/);
    expect(checkExtraWords("JOIN")).toMatch(/already a keyword/);
    expect(checkExtraWords("two words")).toMatch(/one word/);
    expect(checkExtraWords("BASTA\nbasta")).toMatch(/twice/);
  });
  it("the HELP reply must name the business, the phone, the email and STOP", () => {
    expect(checkHelpText("", HELP_EMAIL)).toBeNull();
    expect(checkHelpText(HELP_REPLY, HELP_EMAIL)).toBeNull();
    expect(checkHelpText("For help call us.", HELP_EMAIL)).toMatch(/Hup Up Attractions/);
    expect(checkHelpText(`Hup Up Attractions: call (845) 777-7585. Reply STOP to opt out.`, HELP_EMAIL)).toMatch(/email/);
    expect(validateConfig(configDef("helpReplyText")!, "Hello")).toMatchObject({ ok: false });
    expect(validateConfig(configDef("orderStopGapDays")!, "91")).toMatchObject({ ok: false });
    expect(validateConfig(configDef("orderStopGapDays")!, "14")).toMatchObject({ ok: true });
  });
});

describe("changed in Admin, used at once", () => {
  it("an extra STOP word stops every text and is confirmed by the app (Twilio does not know it)", async () => {
    await publishNow("extraStopWords", "BASTA", null, "test");
    clearSettingsCache();
    expect(detectKeywordDetail("Basta!", true, await extraKeywords())).toEqual({ keyword: "stop", exact: false });
    const phone = "+18455550351";
    await db.insert(schema.customers).values({ phone, name: "Test", marketingOptIn: true });
    const r = await handleInboundSms({ From: phone, To: "+18454157585", Body: "BASTA", MessageSid: "SMr35a" });
    expect(r.keyword).toBe("stop");
    expect(r.reply).toBeTruthy();
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, phone));
    expect([c.smsOptOut, c.marketingOptIn]).toEqual([true, false]);
  });
  it("an extra HELP word gets the Owner's HELP reply; the word HELP itself is still left to Twilio", async () => {
    await publishNow("extraHelpWords", "HILF", null, "test");
    const mine = `Hup Up Attractions help: call (845) 777-7585 or email ${HELP_EMAIL}. Reply STOP to opt out.`;
    await publishNow("helpReplyText", mine, null, "test");
    clearSettingsCache();
    const r = await handleInboundSms({ From: "+18455550352", To: "+18454157585", Body: "hilf", MessageSid: "SMr35b" });
    expect(r).toMatchObject({ keyword: "help", reply: mine });
    const logged = await db.select().from(schema.messages).where(and(eq(schema.messages.toNumber, "+18455550352"), eq(schema.messages.event, "help_reply")));
    expect(logged).toHaveLength(1);
    expect((await handleInboundSms({ From: "+18455550353", To: "+18454157585", Body: "HELP", MessageSid: "SMr35c" })).reply).toBeNull();
  });
  it("an extra NOPROMO word stops promotions only", async () => {
    await publishNow("extraNopromoWords", "NOSALE", null, "test");
    clearSettingsCache();
    expect(detectKeywordDetail("nosale", true, await extraKeywords())).toEqual({ keyword: "nopromo", exact: false });
  });
  it("the STOP line gap follows the setting", async () => {
    const phone = "+18455550354";
    const now = new Date("2026-12-02T15:00:00Z");
    await db.insert(schema.messages).values({ direction: "out", toNumber: phone, contactPhone: phone, body: "x", kind: "transactional", status: "sent", createdAt: new Date(now.getTime() - 20 * 86_400_000) });
    expect(await needsOrderStopLine(phone, now)).toBe(false); // 30 days: sent 20 days ago
    await publishNow("orderStopGapDays", "14", null, "test");
    clearSettingsCache();
    expect(await needsOrderStopLine(phone, now)).toBe(true);
  });
  it("the tab is Owner only, shows the locked rules and saves only its own settings", () => {
    const tab = readFileSync("src/app/admin/(app)/message-triggers/RulesTab.tsx", "utf8");
    expect(tab).toContain("STOP always stops every text");
    expect(tab).toContain("Twilio has no way for the app to change its words"); // O-10: no Twilio API; the app-answers-HELP switch
    const a = readFileSync("src/app/admin/(app)/message-triggers/actions.ts", "utf8");
    expect(a).toContain('if (!RULE_KEYS.includes(key)) throw new ConfigError("Unknown rule.");');
  });
});

describe("the HELP reply at send time (Dec 2 audit)", () => {
  it("a saved reply that fails the save check is never sent; today's reply goes instead", async () => {
    const { helpReply, HELP_REPLY } = await import("@/lib/sms-inbound");
    const { HELP_EMAIL } = await import("@/lib/help-email");
    const good = `Hup Up Attractions: help at (845) 777-7585 or ${HELP_EMAIL}. Reply STOP to opt out.`;
    expect(helpReply(good)).toBe(good);
    expect(helpReply(good.replace(" Reply STOP to opt out.", ""))).toBe(HELP_REPLY);
    expect(helpReply(good + " " + "x".repeat(160))).toBe(HELP_REPLY);
    expect(helpReply("")).toBe(HELP_REPLY);
  });
});

describe("an extra word means only one thing (Dec 2 audit)", () => {
  it("a word already in another list is refused, on any page (the shared publish step)", async () => {
    for (const k of ["extraStopWords", "extraHelpWords", "extraNopromoWords"]) await db.delete(schema.appSettings).where(eq(schema.appSettings.key, k));
    clearSettingsCache();
    await publishNow("extraNopromoWords", "NOMORE", null, "test");
    await expect(publishNow("extraStopWords", "QUITIT\nNOMORE", null, "test")).rejects.toThrow(/listed twice/);
    await publishNow("extraStopWords", "QUITIT", null, "test");
    await expect(publishNow("extraHelpWords", "quitit", null, "test")).rejects.toThrow(/listed twice/);
    clearSettingsCache();
    expect(await extraKeywords()).toEqual({ stop: ["QUITIT"], help: [], nopromo: ["NOMORE"] });
  });  it("an extra word and a text auto-reply keyword never clash, whichever is saved first (Dec 2 audit)", async () => {
    const { saveAutoReply, checkAutoReply } = await import("@/lib/sms-auto-replies");
    const input = { keywords: "PRICES", reply: "Our prices are on the website.", enabled: true, isCatalog: false, repeatAmount: null, repeatUnit: "days" as const, afterReplyId: null, afterAmount: 1, afterUnit: "days" as const, channel: "sms" as const };
    const r = await saveAutoReply(null, input, null, "Abraham");
    expect(r.ok).toBe(true);
    await publishNow("extraStopWords", "QUITIT", null, "test");
    await publishNow("extraNopromoWords", "NOMORE", null, "test");
    // PRICES as an extra STOP word would unsubscribe whoever texts PRICES and the reply would never go out: refused
    await expect(publishNow("extraStopWords", "QUITIT\nPRICES", null, "test")).rejects.toThrow(/keyword of a text auto-reply/);
    await expect(publishNow("extraHelpWords", "prices", null, "test")).rejects.toThrow(/keyword of a text auto-reply/);
    clearSettingsCache();
    expect((await extraKeywords()).stop).toEqual(["QUITIT"]);
    // the other way round: an auto-reply on an extra word is refused
    expect(await checkAutoReply({ ...input, keywords: "quitit" }, null)).toMatch(/already an extra STOP, HELP or NOPROMO word/);
    expect(await checkAutoReply({ ...input, keywords: "nomore" }, null)).toMatch(/already an extra STOP, HELP or NOPROMO word/);
    // an email auto-reply is not a text keyword: fine
    expect(String(await checkAutoReply({ ...input, keywords: "QUITIT", channel: "email", emailMatch: "subject" }, null))).not.toMatch(/extra STOP/);
  });
});
