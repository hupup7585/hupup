import { describe, expect, it, vi } from "vitest";

/* Abraham, Nov 29, 2026, 12:13 AM ET (Hark): JOIN signs the number up for promotional texts right away, no YES step.
 * Decision U26 (Abraham, Nov 30, 2026, 12:30 AM ET, final, replaces "after START ask YES"): START signs the number up
 * for promotions right away too, and brings order texts back after a STOP; no YES step. A STOP wins until the next START
 * or JOIN. 12:31 AM ET: the sign-up confirmation text only the FIRST time a number ever signs up.
 * Each sign-up keeps a consent record with the keyword, the number and the time (Eastern). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleInboundSms } from "@/lib/sms-inbound";
import { SEASONAL_JOIN_CONFIRM_EVENT } from "@/lib/seasonal-confirm";
import { readFileSync } from "node:fs";
import { saveSetting } from "@/lib/settings";
import { startReplyConsoleStep, startReplyMode, START_REPLY_SHORT_DRAFT } from "@/lib/start-reply";
import { WEBSITE_PROMO_SIGNED_UP_SMS } from "@/lib/sms-consent-copy";

let n = 0;
const text = (from: string, body: string) => handleInboundSms({ From: from, To: "+18454157585", Body: body, MessageSid: `SMwb35-${++n}` });
const customer = async (phone: string) => (await db.select().from(schema.customers).where(eq(schema.customers.phone, phone)))[0];
const promoOn = async (phone: string) => (await customer(phone))?.marketingOptIn === true;
const sentEvents = async (phone: string) => (await db.select().from(schema.messages).where(and(eq(schema.messages.toNumber, phone), eq(schema.messages.direction, "out")))).map((m) => m.event);
const promoOptIns = (phone: string) => db.select().from(schema.smsConsents).where(and(eq(schema.smsConsents.phone, phone), eq(schema.smsConsents.scope, "marketing"), eq(schema.smsConsents.action, "opt_in")));

const confirms = async (p: string) => (await sentEvents(p)).filter((e) => e === SEASONAL_JOIN_CONFIRM_EVENT).length;

/* WB-35 (deep check website, Dec 2, 2026): Twilio's own START / JOIN reply (a console step) and the app's one confirmation. */
describe("WB-35: START and JOIN replies", () => {
  it("each choice shows its console step; console (default) changes nothing", async () => {
    expect(startReplyMode({})).toBe("console");
    expect(startReplyConsoleStep("console").text).toBeNull();
    expect(startReplyConsoleStep("approved").text).toBe(WEBSITE_PROMO_SIGNED_UP_SMS);
    expect(startReplyConsoleStep("short")).toMatchObject({ text: START_REPLY_SHORT_DRAFT, draft: true });
    expect(startReplyConsoleStep("app").step).toMatch(/turn off/);
    expect(readFileSync("src/app/admin/(app)/message-triggers/RulesTab.tsx", "utf8")).toContain("startReplyConsoleStep(startReplyMode(s))");
  });
  for (const mode of ["console", "app"] as const)
    it(`${mode}: START, JOIN, and STOP then START each give one app confirmation per number, for good`, async () => {
      await saveSetting("startReplyMode" as never, mode as never);
      const a = mode === "app" ? "+18455550351" : "+18455550352";
      const b = mode === "app" ? "+18455550353" : "+18455550354";
      await text(a, "START");
      await text(b, "JOIN");
      expect(await confirms(a)).toBe(1);
      expect(await confirms(b)).toBe(1);
      await text(a, "STOP");
      await text(a, "START");
      await text(b, "JOIN");
      expect(await confirms(a)).toBe(1);
      expect(await confirms(b)).toBe(1);
    });
});
