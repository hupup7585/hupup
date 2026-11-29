import { describe, expect, it, vi } from "vitest";

/* Abraham, Nov 29, 2026, 12:13 AM ET (Hark): JOIN signs the number up for promotional texts right away, no YES step.
 * START turns texts back on as today and then asks YES to join promotions (the approved promotional YES request); the
 * number is signed up for promotions only after it replies YES. A STOP wins until the next START or JOIN.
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

let n = 0;
const text = (from: string, body: string) => handleInboundSms({ From: from, To: "+18454157585", Body: body, MessageSid: `SMn29-${++n}` });
const customer = async (phone: string) => (await db.select().from(schema.customers).where(eq(schema.customers.phone, phone)))[0];
const promoOn = async (phone: string) => (await customer(phone))?.marketingOptIn === true;
const sentEvents = async (phone: string) => (await db.select().from(schema.messages).where(and(eq(schema.messages.toNumber, phone), eq(schema.messages.direction, "out")))).map((m) => m.event);
const promoOptIns = (phone: string) => db.select().from(schema.smsConsents).where(and(eq(schema.smsConsents.phone, phone), eq(schema.smsConsents.scope, "marketing"), eq(schema.smsConsents.action, "opt_in")));

describe("Nov 29 rule: JOIN and START for promotional texts", () => {
  it("JOIN alone: signed up right away (no YES), the approved sign-up confirmation, a consent record with keyword, number and Eastern time", async () => {
    const p = "+18455550901";
    await text(p, "join");
    expect(await promoOn(p)).toBe(true);
    const [r] = await promoOptIns(p);
    expect(r).toMatchObject({ phone: p, keyword: "JOIN", source: "keyword", method: "keyword" });
    expect(r.response).toMatch(/texted "join" on .* ET$/);
    expect(await sentEvents(p)).toContain(SEASONAL_JOIN_CONFIRM_EVENT);
    expect(await sentEvents(p)).not.toContain("promo_confirm_request");
  });

  it("START alone: asks YES (the approved promotional YES request), not signed up yet", async () => {
    const p = "+18455550902";
    await text(p, "START");
    expect(await promoOn(p)).toBe(false);
    expect(await sentEvents(p)).toContain("promo_confirm_request");
    expect(await promoOptIns(p)).toHaveLength(0);
  });

  it("START then YES: signed up", async () => {
    const p = "+18455550903";
    await text(p, "START");
    await text(p, "YES");
    expect(await promoOn(p)).toBe(true);
    expect(await promoOptIns(p)).toHaveLength(1);
  });

  it("START then JOIN: signed up by the JOIN", async () => {
    const p = "+18455550904";
    await text(p, "START");
    expect(await promoOn(p)).toBe(false);
    await text(p, "JOIN");
    expect(await promoOn(p)).toBe(true);
    expect((await promoOptIns(p)).map((r) => r.keyword)).toEqual(["JOIN"]);
  });

  it("STOP wins until the next START or JOIN: JOIN, STOP (off), START (asks, still off for promos), JOIN (on)", async () => {
    const p = "+18455550905";
    await text(p, "JOIN");
    expect(await promoOn(p)).toBe(true);
    await text(p, "STOP");
    expect(await promoOn(p)).toBe(false);
    expect((await customer(p)).smsOptOut).toBe(true);
    await text(p, "YES"); // a YES with nothing asked does nothing
    expect(await promoOn(p)).toBe(false);
    await text(p, "START");
    expect(await promoOn(p)).toBe(false);
    await text(p, "JOIN");
    expect(await promoOn(p)).toBe(true);
    expect((await customer(p)).smsOptOut).toBe(false);
  });

  it("STOP, then START, then YES: order texts back, then the promotional YES question; a second YES signs up", async () => {
    const p = "+18455550906";
    await text(p, "STOP");
    await text(p, "START");
    expect(await promoOn(p)).toBe(false);
    await text(p, "YES"); // order and service texts again (as today)
    expect((await customer(p)).smsOptOut).toBe(false);
    expect(await promoOn(p)).toBe(false);
    expect(await sentEvents(p)).toContain("promo_confirm_request");
    await text(p, "YES");
    expect(await promoOn(p)).toBe(true);
  });

  it("JOIN after STOP turns promotions on only: order texts still need START and YES", async () => {
    const p = "+18455550907";
    await text(p, "STOP");
    await text(p, "JOIN");
    expect(await promoOn(p)).toBe(true);
    const [last] = (await db.select().from(schema.smsConsents).where(and(eq(schema.smsConsents.phone, p), eq(schema.smsConsents.scope, "transactional")))).slice(-1);
    expect(last.action).toBe("opt_out");
  });

  it("already signed up: JOIN or START adds nothing and asks nothing", async () => {
    const p = "+18455550908";
    await text(p, "JOIN");
    const before = (await sentEvents(p)).length;
    await text(p, "JOIN");
    await text(p, "START");
    expect(await promoOptIns(p)).toHaveLength(1);
    expect((await sentEvents(p)).length).toBe(before);
  });

  it("deep check Nov 29 T4: STOP, JOIN, START, YES: promotions from the JOIN, and START + YES brings order texts back (before: START did nothing)", async () => {
    const p = "+18455550961";
    await text(p, "HELLO"); // a known number first
    await text(p, "STOP");
    await text(p, "JOIN");
    expect(await promoOn(p)).toBe(true);
    const { recordConsent } = await import("@/lib/sms-consent");
    const { hasTransactionalConsent } = await import("@/lib/sms");
    expect(await hasTransactionalConsent(p)).toBe(false); // order texts still stopped after JOIN
    // and no website or staff opt-in may undo that STOP (only START + YES)
    await expect(recordConsent({ phone: p, scope: "transactional", action: "opt_in", source: "web", method: "checkbox", wording: "W", wordingVersion: "web-2026-11-05" })).rejects.toThrow(/STOP/);
    await text(p, "START");
    const pending = await db.select().from(schema.smsReenrollRequests).where(and(eq(schema.smsReenrollRequests.phone, p), eq(schema.smsReenrollRequests.scope, "transactional")));
    expect(pending).toHaveLength(1);
    await text(p, "YES");
    expect(await hasTransactionalConsent(p)).toBe(true);
    expect(await promoOn(p)).toBe(true); // still signed up for promotions
  });
  it("deep check Nov 29 T30: START + YES and the promotional YES keep the request time in New York time (ET), never UTC", async () => {
    const p = "+18455550962";
    await text(p, "HELLO");
    await text(p, "STOP");
    await text(p, "START");
    await text(p, "YES");
    const rows = await db.select().from(schema.smsConsents).where(and(eq(schema.smsConsents.phone, p), eq(schema.smsConsents.action, "opt_in")));
    const r = rows.find((x) => x.scope === "transactional");
    expect(r?.response).toMatch(/to the START confirmation sent [A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2}\s?[AP]M ET$/);
    expect(r?.response).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
  });
});
