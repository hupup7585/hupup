import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Decision 17 (Abraham, Nov 29, 2026, 10:53 PM ET, final): a WEBSITE promotions sign-up is enrolled right away (no YES
 * reply) and gets exactly one confirmation text in his words; the phone key, staff sign-ups and START keep their YES
 * step. The promo limit is 5 a year (Admin setting, default 5): the 6th promo of the year is blocked. In-memory database;
 * every text goes through the real send path to a fake Twilio.
 */
const h = vi.hoisted(() => ({ sent: [] as { to: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "198.51.100.17", "user-agent": "UA" }) }));
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({ messages: { create: async (p: { to: string; body: string }) => (h.sent.push({ to: p.to, body: p.body }), { sid: `SM${h.sent.length}`, status: "queued" }) } }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { signUpWithCode } from "./helpers/signup-with-code"; // phone check (Nov 30, 2026): both steps, code texts left out
import { WEBSITE_PROMO_SIGNED_UP_SMS } from "@/lib/sms-consent-copy";
import { promosThisYear, sendMessage } from "@/lib/sms";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configExplanation } from "@/lib/config-explanations";
import { specFor } from "@/lib/config-registry";

// Abraham, 10:58 PM ET (replaces 10:53 PM): four parts, a blank line between them, no period after the link
const EXACT = [
  "Hup Up Attractions:",
  "You are now signed up for our text offers!",
  "You will stay informed about our latest deals and new attractions, you will never miss any offer!",
  "Up to 5 offers a year, Message and data rates may apply. Reply HELP for help or STOP to cancel. You can see our SMS Terms by visiting hupupattractions.com/sms-terms",
].join("\n\n");
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const NOON = new Date("2026-11-10T17:00:00Z");

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
});

describe("decision 17: website promotions sign-up", () => {
  it("his exact words with the line breaks (a blank line between parts, no period after the link)", () => {
    expect(WEBSITE_PROMO_SIGNED_UP_SMS).toBe(EXACT);
    expect(WEBSITE_PROMO_SIGNED_UP_SMS.split("\n")).toEqual([
      "Hup Up Attractions:",
      "",
      "You are now signed up for our text offers!",
      "",
      "You will stay informed about our latest deals and new attractions, you will never miss any offer!",
      "",
      "Up to 5 offers a year, Message and data rates may apply. Reply HELP for help or STOP to cancel. You can see our SMS Terms by visiting hupupattractions.com/sms-terms",
    ]);
    expect(EXACT.endsWith("hupupattractions.com/sms-terms")).toBe(true);
  });

  it("promotions box: signed up right away, one confirmation text with his exact words, no YES request", async () => {
    h.sent.length = 0;
    const r = await signUpWithCode(form({ phone: "8455551701", marketing: "on" }), h.sent);
    expect(r).toMatchObject({ ok: true, promo: true });
    expect(h.sent).toEqual([{ to: "+18455551701", body: EXACT }]); // the text Twilio is given keeps every line break
    expect(h.sent[0].body.split("\n\n")).toHaveLength(4);
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, "+18455551701"));
    expect(c.marketingOptIn).toBe(true);
    const consents = await db.select().from(schema.smsConsents).where(eq(schema.smsConsents.phone, "+18455551701"));
    expect(consents.map((x) => [x.scope, x.action, x.source])).toEqual([["marketing", "opt_in", "web"]]);
    expect(await db.select().from(schema.smsReenrollRequests).where(eq(schema.smsReenrollRequests.phone, "+18455551701"))).toEqual([]);
  });

  it("both boxes: one text for each program, the promotions one in his exact words", async () => {
    h.sent.length = 0;
    const r = await signUpWithCode(form({ phone: "8455551702", marketing: "on", transactional: "on" }), h.sent);
    expect(r).toMatchObject({ ok: true, orders: true, promo: true });
    expect(h.sent).toHaveLength(2);
    expect(h.sent.filter((s) => s.body === EXACT)).toHaveLength(1);
    expect(h.sent.some((s) => /YES/.test(s.body))).toBe(false);
  });

  it("the phone key, staff sign-ups and START keep the YES step (their confirmation request is unchanged)", async () => {
    const { requestPromoByCustomer } = await import("@/lib/sms-reenroll");
    h.sent.length = 0;
    await requestPromoByCustomer("+18455551703", "phone key (test)");
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].body).toMatch(/Reply YES within 24 hours to confirm/);
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, "+18455551703"));
    expect(c.marketingOptIn).toBe(false);
  });
});

describe("decision 17: 5 promotional texts a year", () => {
  it("the Admin setting starts at 5 and has a plain explanation", () => {
    expect(SETTING_DEFAULTS.promosPerYear).toBe("5");
    expect(specFor("promosPerYear")).toMatchObject({ mode: "edit", label: "Promo texts per customer per year (most)", min: 1, max: 12 });
    expect(configExplanation("promosPerYear")?.what).toContain("Abraham decided 5");
  });

  it("with 5 promos this year the 6th is blocked; with 4, the yearly limit does not block the 5th", async () => {
    const [five, four] = await db
      .insert(schema.customers)
      .values([
        { name: "Five", phone: "+18455551705", marketingOptIn: true, timeZone: "America/New_York" },
        { name: "Four", phone: "+18455551704", marketingOptIn: true, timeZone: "America/New_York" },
      ])
      .returning();
    for (const [c, n] of [[five, 5], [four, 4]] as const)
      for (let i = 0; i < n; i++)
        await db.insert(schema.messages).values({ direction: "out", toNumber: c.phone!, contactPhone: c.phone!, body: "promo", kind: "marketing", status: "delivered", customerId: c.id, createdAt: new Date(`2026-0${i + 1}-15T17:00:00Z`) });
    expect(await promosThisYear("+18455551705", NOON)).toBe(5);
    expect(await sendMessage({ to: "+18455551705", body: "Another deal", kind: "marketing", now: NOON })).toMatchObject({ sent: false, blocked: "yearly_limit" });
    expect(await promosThisYear("+18455551705", NOON)).toBe(5);
    const r4 = await sendMessage({ to: "+18455551704", body: "Another deal", kind: "marketing", now: NOON });
    expect((r4 as { blocked?: string }).blocked).not.toBe("yearly_limit");
  });
});
