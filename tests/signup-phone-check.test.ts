import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Text sign-up phone check (Abraham, Nov 30, 2026, 10:14 PM and 10:16 PM ET, via Hark): anybody could type someone
 * else's number on the landing page, tick the box and sign that number up. Now the site texts a 6-digit code and the
 * number is signed up only when the right code is typed back. In-memory database; every text goes through the real
 * send path to a fake Twilio.
 */
const h = vi.hoisted(() => ({ sent: [] as { to: string; body: string }[], ip: "198.51.100.77" }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": h.ip, "user-agent": "UA-test" }) }));
vi.mock("@/lib/twilio-client", () => ({
  getTwilio: () => ({ messages: { create: async (p: { to: string; body: string }) => (h.sent.push({ to: p.to, body: p.body }), { sid: `SM${h.sent.length}`, status: "queued" }) } }),
}));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { signUpForTexts, verifySignUpCode } from "@/app/text-alerts/actions";
import { PROMO_JOINED_LINE, SIGNUP_CODE_ACTION, SIGNUP_CODE_WORDS, UNPROVEN_FROM, countUnprovenWebPromos, signupCodeSms, unprovenWebPromo } from "@/lib/signup-code";
import { WEBSITE_PROMO_SIGNED_UP_SMS } from "@/lib/sms-consent-copy";
import { webConsentCopy } from "@/lib/sms-terms-v2";
import { checkEligibility } from "@/lib/sms";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const code = (c: string, phone: string) => form({ phone, code: c });
const fixCode = (c: number) => vi.spyOn(crypto, "randomInt").mockImplementation((() => c) as never);
const consents = (phone: string) => db.select().from(schema.smsConsents).where(eq(schema.smsConsents.phone, phone));
const pendingRows = (phone: string) => db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, SIGNUP_CODE_ACTION), eq(schema.auditLog.entityId, phone)));

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.TWILIO_PHONE_NUMBER = "+18454157585";
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  h.ip = "198.51.100.77";
});

describe("step 1: a code is texted, nothing is signed up yet", () => {
  it("the code text is exactly Hark's words (no link, no promotion, nothing added)", async () => {
    fixCode(482913);
    h.sent.length = 0;
    const r = await signUpForTexts({}, form({ phone: "845-555-2101", marketing: "on", source: "/" }));
    expect(r).toEqual({ codeSent: true, phone: "(845) 555-2101" });
    expect(h.sent).toEqual([{ to: "+18455552101", body: "Hup Up Attractions: Your code is 482913. It expires in 10 minutes." }]);
    expect(signupCodeSms("123456")).toBe("Hup Up Attractions: Your code is 123456. It expires in 10 minutes.");
    expect(h.sent[0].body).not.toMatch(/http|www|\.com|STOP|offer|deal/i);
  });

  it("no consent record, no confirmation text, not on the promotions list: only a pending row that ends in 10 minutes", async () => {
    expect(await consents("+18455552101")).toEqual([]);
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, "+18455552101"));
    expect(c?.marketingOptIn ?? false).toBe(false);
    const [p] = await pendingRows("+18455552101");
    const after = p.after as Record<string, unknown>;
    expect(after.status).toBe("pending");
    expect(JSON.stringify(after)).not.toContain("482913"); // only a keyed hash of the code is kept
    expect(new Date(String(after.expiresAt)).getTime() - p.createdAt.getTime()).toBe(10 * 60 * 1000);
    expect(p.ip).toBe("198.51.100.77");
  });

  it("a number that replied STOP gets no code", async () => {
    await db.insert(schema.customers).values({ phone: "+18455552102", smsOptOut: true });
    h.sent.length = 0;
    expect(await signUpForTexts({}, form({ phone: "8455552102", marketing: "on" }))).toEqual({ stopped: true });
    expect(h.sent).toEqual([]);
  });

  it("the hidden bot box: no code is texted and nothing is saved", async () => {
    h.sent.length = 0;
    const r = await signUpForTexts({}, form({ phone: "8455552103", marketing: "on", company: "Acme" }));
    expect(r.codeSent).toBe(true);
    expect(h.sent).toEqual([]);
    expect(await pendingRows("+18455552103")).toEqual([]);
    expect(await verifySignUpCode({}, form({ phone: "(845) 555-2103", code: "000000", company: "Acme" }))).not.toHaveProperty("ok");
  });
});

describe("step 2: only the right code signs the number up", () => {
  it("a wrong code is refused and saves nothing; the right one signs up, records 'verified by code', then the approved text goes out", async () => {
    fixCode(111222);
    await signUpForTexts({}, form({ phone: "8455552201", marketing: "on", source: "/" }));
    h.sent.length = 0;
    const wrong = await verifySignUpCode({}, code("999999", "(845) 555-2201"));
    expect(wrong).toMatchObject({ error: SIGNUP_CODE_WORDS.wrong, codeSent: true });
    expect(await consents("+18455552201")).toEqual([]);
    expect(h.sent).toEqual([]);

    const ok = await verifySignUpCode({}, code("111222", "(845) 555-2201"));
    expect(ok).toMatchObject({ ok: true, promo: true });
    const [rec] = await consents("+18455552201");
    expect(rec).toMatchObject({ scope: "marketing", action: "opt_in", source: "web", method: "checkbox", ip: "198.51.100.77", userAgent: "UA-test", pageUrl: "https://hupup.example/", wording: webConsentCopy().marketing });
    expect(rec.response).toContain("verified by code");
    expect(rec.createdAt).toBeInstanceOf(Date);
    expect(h.sent).toEqual([{ to: "+18455552201", body: WEBSITE_PROMO_SIGNED_UP_SMS }]); // Abraham's approved confirmation, after the code
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.phone, "+18455552201"));
    expect(c.marketingOptIn).toBe(true);
  });

  it("a code works once", async () => {
    expect(await verifySignUpCode({}, code("111222", "(845) 555-2201"))).toMatchObject({ error: SIGNUP_CODE_WORDS.expired });
  });

  it("the order texts box is also saved only after the code, with its own wording and the proof", async () => {
    fixCode(333444);
    await signUpForTexts({}, form({ phone: "8455552202", transactional: "on", firstName: "Dina" }));
    expect(await consents("+18455552202")).toEqual([]);
    expect(await verifySignUpCode({}, code("333444", "(845) 555-2202"))).toMatchObject({ ok: true, orders: true });
    const [rec] = await consents("+18455552202");
    expect(rec).toMatchObject({ scope: "transactional", wording: webConsentCopy().transactional, pageUrl: "https://hupup.example/text-alerts" });
    expect(rec.response).toContain("verified by code");
  });

  it("5 wrong tries end the code: even the right code then needs a new one", async () => {
    fixCode(555666);
    await signUpForTexts({}, form({ phone: "8455552203", marketing: "on" }));
    for (let i = 0; i < 4; i++) expect((await verifySignUpCode({}, code("000001", "(845) 555-2203"))).error).toBe(SIGNUP_CODE_WORDS.wrong);
    expect((await verifySignUpCode({}, code("000001", "(845) 555-2203"))).error).toBe(SIGNUP_CODE_WORDS.tooManyTries);
    expect((await verifySignUpCode({}, code("555666", "(845) 555-2203"))).error).toBe(SIGNUP_CODE_WORDS.tooManyTries);
    expect(await consents("+18455552203")).toEqual([]);
  });

  it("after 10 minutes the code has expired and saves nothing", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T15:00:00Z"));
    fixCode(777888);
    await signUpForTexts({}, form({ phone: "8455552204", marketing: "on" }));
    vi.setSystemTime(new Date("2026-12-01T15:10:01Z"));
    expect((await verifySignUpCode({}, code("777888", "(845) 555-2204"))).error).toBe(SIGNUP_CODE_WORDS.expired);
    expect(await consents("+18455552204")).toEqual([]);
  });

  it("asking again ends the earlier code: only the newest works", async () => {
    fixCode(100001);
    await signUpForTexts({}, form({ phone: "8455552205", marketing: "on" }));
    fixCode(100002);
    await signUpForTexts({}, form({ phone: "8455552205", marketing: "on" }));
    expect((await verifySignUpCode({}, code("100001", "(845) 555-2205"))).error).toBe(SIGNUP_CODE_WORDS.wrong);
    expect(await verifySignUpCode({}, code("100002", "(845) 555-2205"))).toMatchObject({ ok: true });
  });
});

describe("limits: 3 codes per number and 10 per internet address in an hour", () => {
  it("the 4th code for one number in an hour is refused; an hour later it works", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T16:00:00Z"));
    h.sent.length = 0;
    for (let i = 0; i < 3; i++) {
      h.ip = `192.0.2.${10 + i}`;
      expect((await signUpForTexts({}, form({ phone: "8455552301", marketing: "on" }))).codeSent).toBe(true);
    }
    h.ip = "192.0.2.20";
    expect((await signUpForTexts({}, form({ phone: "8455552301", marketing: "on" }))).error).toBe(SIGNUP_CODE_WORDS.tooManyCodes);
    expect(h.sent).toHaveLength(3);
    vi.setSystemTime(new Date("2026-12-01T17:00:01Z"));
    expect((await signUpForTexts({}, form({ phone: "8455552301", marketing: "on" }))).codeSent).toBe(true);
  });

  it("the 11th code from one internet address in an hour is refused, also when asked all at once", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T18:00:00Z"));
    h.ip = "203.0.113.200";
    h.sent.length = 0;
    const rs = await Promise.all(Array.from({ length: 14 }, (_, i) => signUpForTexts({}, form({ phone: `84555524${String(i).padStart(2, "0")}`, marketing: "on" }))));
    expect(rs.filter((r) => r.codeSent)).toHaveLength(10);
    expect(rs.filter((r) => r.error === SIGNUP_CODE_WORDS.tooManyCodes)).toHaveLength(4);
    expect(h.sent).toHaveLength(10);
  });
});

describe("sign-ups saved without the code (item 7)", () => {
  const add = (phone: string, at: Date, extra: Partial<typeof schema.smsConsents.$inferInsert> = {}) =>
    db.insert(schema.smsConsents).values({ phone, scope: "marketing", action: "opt_in", source: "web", method: "checkbox", response: "checked", wording: "w", wordingVersion: "v", pageUrl: "https://hupup.example/", createdAt: at, ...extra });
  const promoCustomer = async (phone: string) => (await db.insert(schema.customers).values({ phone, marketingOptIn: true, marketingOptInAt: new Date() }).returning())[0];
  const NOON = new Date("2026-12-02T17:00:00Z");

  it("a website box saved since decision 17 without the code gets no promotional text", async () => {
    const c = await promoCustomer("+18455552501");
    await add("+18455552501", new Date("2026-11-30T15:00:00Z"));
    expect(await unprovenWebPromo("+18455552501")).toBe(true);
    expect(await checkEligibility({ to: "+18455552501", kind: "marketing", customer: c, now: NOON })).toBe("no_marketing_consent");
  });

  it("proven sign-ups still get promotions: with the code, before decision 17 (YES was needed), or by JOIN from the phone", async () => {
    const a = await promoCustomer("+18455552502");
    await add("+18455552502", new Date("2026-11-30T15:00:00Z"), { response: "checked; verified by code" });
    const b = await promoCustomer("+18455552503");
    await add("+18455552503", new Date(UNPROVEN_FROM.getTime() - 60_000));
    const j = await promoCustomer("+18455552504");
    await add("+18455552504", new Date("2026-11-30T15:00:00Z"));
    await add("+18455552504", new Date("2026-11-30T16:00:00Z"), { source: "keyword", method: "keyword", keyword: "JOIN" });
    for (const c of [a, b, j]) expect(await checkEligibility({ to: c.phone!, kind: "marketing", customer: c, now: NOON }), c.phone!).toBeNull();
  });

  it("only the two sign-up forms count: a pay page box or a consent with no page is not on this list", async () => {
    const p = await promoCustomer("+18455552505");
    await add("+18455552505", new Date("2026-11-30T15:00:00Z"), { pageUrl: "https://hupup.example/pay/1042" });
    expect(await unprovenWebPromo("+18455552505")).toBe(false);
    expect(await checkEligibility({ to: p.phone!, kind: "marketing", customer: p, now: NOON })).toBeNull();
    const t = await promoCustomer("+18455552506");
    await add("+18455552506", new Date("2026-11-30T15:00:00Z"), { pageUrl: "https://hupup.example/text-alerts" });
    expect(await unprovenWebPromo(t.phone!)).toBe(true);
    await db.insert(schema.smsConsents).values({ phone: "+18455552506", scope: "marketing", action: "opt_in", source: "keyword", method: "keyword", keyword: "JOIN", wording: "w", wordingVersion: "v" }); // proven by JOIN
  });

  it("outside texting hours: a proven sign-up's promotion is still held for the next window; only an unproven one is refused", async () => {
    const NIGHT = new Date("2026-12-03T03:30:00Z"); // 10:30 PM ET
    const proven = await promoCustomer("+18455552507");
    await add("+18455552507", new Date("2026-11-30T15:00:00Z"), { response: "checked; verified by code" });
    expect(await checkEligibility({ to: proven.phone!, kind: "marketing", customer: proven, now: NIGHT })).toBe("quiet_hours"); // held, as before
    const plain = await promoCustomer("+18455552508");
    await db.insert(schema.smsConsents).values({ phone: "+18455552508", scope: "marketing", action: "opt_in", source: "web", method: "checkbox", wording: "w", wordingVersion: "v" }); // no page: not a sign-up form
    expect(await checkEligibility({ to: plain.phone!, kind: "marketing", customer: plain, now: NIGHT })).toBe("quiet_hours");
    const unproven = await promoCustomer("+18455552509");
    await add("+18455552509", new Date("2026-11-30T15:00:00Z"));
    expect(await checkEligibility({ to: unproven.phone!, kind: "marketing", customer: unproven, now: NIGHT })).toBe("no_marketing_consent");
    await db.insert(schema.smsConsents).values({ phone: "+18455552509", scope: "marketing", action: "opt_in", source: "keyword", method: "keyword", keyword: "JOIN", wording: "w", wordingVersion: "v" }); // proven by JOIN (keeps the count below)
  });

  it("the count of such numbers (no numbers listed)", async () => {
    expect(await countUnprovenWebPromos()).toBe(1);
  });

  it("such a number signing up again with the code is proven (a new record with the proof)", async () => {
    fixCode(424242);
    await signUpForTexts({}, form({ phone: "8455552501", marketing: "on" }));
    h.sent.length = 0;
    expect(await verifySignUpCode({}, code("424242", "(845) 555-2501"))).toMatchObject({ ok: true, promo: true });
    expect(await unprovenWebPromo("+18455552501")).toBe(false);
    expect(await countUnprovenWebPromos()).toBe(0);
  });
});

describe("the page", () => {
  it("Abraham's exact line after the right code (Nov 30, 2026, 10:16 PM ET)", () => {
    expect(PROMO_JOINED_LINE).toBe("Your phone number has successfully joined our promos.");
  });
  it("both sign-up forms (landing page and /text-alerts) go through the code step", () => {
    for (const f of ["src/components/site/StayInformed.tsx", "src/app/text-alerts/SignUpForm.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toContain("<SignUpCodeStep");
      expect(src, f).toContain("PROMO_JOINED_LINE");
    }
    const step = readFileSync("src/components/site/SignUpCodeStep.tsx", "utf8");
    expect(step).toContain('autoComplete="one-time-code"');
    expect(step).toMatch(/name="company"[^\n]*className="hidden"/); // the hidden bot box on the code step too
  });
});
