import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Abraham's ideas list (Dec 4, 2026), Website #9 quote reminder sent automatically, #11 referral codes, #12 loyalty
   discount, #13 waitlist for booked dates. Every switch Off (today's behavior). A customer message needs the Owner's own
   words (a draft is never sent), consent, and never goes on Shabbos or Yom Tov. In-memory database; nothing is sent. */
const h = vi.hoisted(() => ({ s: {} as Record<string, unknown>, sms: [] as string[], mails: [] as string[], consent: true, locked: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.s }) };
});
vi.mock("@/lib/sms-consent", async (orig) => ({ ...(await orig<typeof import("@/lib/sms-consent")>()), orderTextsStopped: async () => !h.consent, consentState: async () => ({ transactional: { action: h.consent ? "opt_in" : "opt_out" } }) }));
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), bookingLock: () => ({ locked: h.locked, reason: h.locked ? "Shabbes" : null, opensAt: null }) }));
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendSms: async (_to: string, body: string) => (h.sms.push(body), { sent: true }),
  sendEmail: async (_to: string, _s: string, body: string) => (h.mails.push(body), { sent: true }),
}));

import { readFileSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { titleCase } from "@/lib/title-case";
import { FIXED_PAGE_TITLES } from "@/lib/site-seo";
import { addDays, todayISO } from "@/lib/dates";
import * as X from "@/lib/web-ideas-4";

const PREVIEW = { VERCEL_ENV: "preview" };
const LIVE = { VERCEL_ENV: "production" };
const T = todayISO();
let productId = 0, customerId = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 1 }).returning();
  productId = p.id;
  const [cu] = await db.insert(schema.customers).values({ phone: "+18455550177", name: "Rivky Weiss" }).returning();
  customerId = cu.id;
  for (const status of ["PICKED_UP", "PICKED_UP", "CANCELLED"]) await db.insert(schema.orders).values({ channel: "PHONE", customerId: cu.id, eventDate: "2026-10-01", pickupDate: "2026-10-02", status } as never);
});
beforeEach(() => {
  h.s = {};
  h.sms = [];
  h.mails = [];
  h.consent = true;
  h.locked = false;
});

describe("ideas list: #9 #11 #12 #13", () => {
  it("every switch Off; Off changes nothing (today's behavior)", async () => {
    for (const k of ["quoteAutoRemindOn", "siteReferralOn", "siteLoyaltyOn", "siteLoyaltyLineOn", "siteWaitlistOn"]) expect(SETTING_DEFAULTS[k as keyof typeof SETTING_DEFAULTS], k).toBe(false);
    expect(SETTING_DEFAULTS.siteWaitlistNotify).toBe("staff");
    expect(await X.runQuoteReminders()).toMatchObject({ skipped: "switch off" });
    expect(await X.runWaitlist(async () => "free")).toMatchObject({ skipped: "switch off" });
    expect(await X.requestNotes(h.s, { referral: "R1", phone: "8455550177" })).toEqual([]);
    expect(X.referWords(h.s, PREVIEW)).toBeNull();
    expect(X.loyalWords(h.s, PREVIEW)).toBeNull();
    expect(X.waitlistWords(h.s, PREVIEW)).toBeNull();
    await expect(X.joinWaitlist({ productId, date: T, name: "A", phone: "8455550100" }, async () => "booked")).rejects.toThrow("off");
  });

  it("draft words on previews only; labels in Title Case; no contractions, ALL CAPS or Middletown", () => {
    h.s = { siteReferralOn: true, siteLoyaltyOn: true, siteLoyaltyLineOn: true, siteLoyaltyPercent: "5", siteWaitlistOn: true };
    expect(X.referWords(h.s, PREVIEW)).toEqual(X.DRAFT_REFER_WORDS);
    expect(X.referWords(h.s, LIVE)).toBeNull();
    expect(X.loyalWords(h.s, PREVIEW)?.line).toBe("Welcome back! Returning customers save 5% on their rental.");
    expect(X.loyalWords({ ...h.s, siteLoyaltyPercent: "0" }, PREVIEW)).toBeNull();
    expect(X.waitlistWords(h.s, LIVE)).toBeNull();
    expect(X.waitlistWords({ ...h.s, siteWaitlistWords: Object.entries(X.DRAFT_WAITLIST_WORDS).map(([k, v]) => `${k}: ${v}`).join("\n") }, LIVE)).toEqual(X.DRAFT_WAITLIST_WORDS);
    for (const [k, v] of Object.entries({ ...X.DRAFT_REFER_WORDS, ...X.DRAFT_LOYAL_WORDS, ...X.DRAFT_WAITLIST_WORDS })) {
      if (!/[.!?]$/.test(v)) expect(v, k).toBe(titleCase(v));
      expect(v, k).not.toMatch(/n't|'re|'ll|Oops|\b[A-Z]{3,}\b|Middletown/);
    }
    expect(X.checkMessageWords("Hi {name}, {bogus}")).toMatch(/Unknown blank/);
    expect(X.checkMessageWords("We serve Middletown")).toMatch(/never shown/);
    expect(X.checkMessageWords("Hi {name}, your quote {number} is good until {date}. Call {phone}.")).toBeNull();
  });

  it("#9 one reminder per open quote with the Owner's words; never a draft, never on Shabbos; recorded for Quote Tools", async () => {
    const [q] = await db.insert(schema.bookInvoices).values({ customerName: "Rivky Weiss", customerPhone: "+18455550177", customerEmail: "r@example.com", issueDate: addDays(T, -5), dueDate: T, amountCents: 30000, kind: "quote", status: "open", number: `Q-9-${Date.now()}` } as never).returning();
    h.s = { quoteAutoRemindOn: true, quoteExpiryDays: "7", quoteReminderDays: "3" };
    expect(await X.runQuoteReminders()).toMatchObject({ skipped: "no Owner's words yet" });
    h.s.quoteAutoRemindWords = "Hi {name}, your quote {number} is good until {date}. Call {phone} to book it.";
    h.locked = true;
    expect(await X.runQuoteReminders()).toMatchObject({ due: 1, sent: 0 });
    h.locked = false;
    expect(await X.runQuoteReminders()).toMatchObject({ due: 1, sent: 1 });
    expect(h.sms[0]).toMatch(/^Hi Rivky, your quote Q-9-\d+ is good until \w+day, \w+ \w+\. Call \(845\) 777-7585 to book it\.$/);
    expect(h.mails).toEqual([]); // text by default
    expect(await X.runQuoteReminders()).toMatchObject({ due: 0, sent: 0 }); // once
    const ev = await db.select().from(schema.staffEntries).where(eq(schema.staffEntries.kind, "quote_event"));
    expect(ev.some((e) => e.data.quoteId === q.id && e.data.event === "reminder")).toBe(true);
  });

  it("#9 no consent for texts: falls back to email; email channel never texts", async () => {
    await db.insert(schema.bookInvoices).values({ customerName: "Leah", customerPhone: "+18455550188", customerEmail: "l@example.com", issueDate: addDays(T, -5), dueDate: T, amountCents: 100, kind: "quote", status: "open", number: `Q-9b-${Date.now()}` } as never);
    h.s = { quoteAutoRemindOn: true, quoteExpiryDays: "7", quoteReminderDays: "3", quoteAutoRemindWords: "Hi {name}." };
    h.consent = false;
    expect(await X.runQuoteReminders()).toMatchObject({ sent: 1 });
    expect(h.sms).toEqual([]);
    expect(h.mails).toEqual(["Hi Leah."]);
  });

  it("#11 referral: a real code gives staff both discounts; a wrong or own code says so; #12 loyalty after enough rentals", async () => {
    h.s = { siteReferralOn: true, siteReferralNewDollars: "20", referralRewardDollars: "25" };
    expect(X.parseReferral(" r 12 ")).toBe(12);
    expect(X.parseReferral("12")).toBeNull();
    const n = await X.requestNotes(h.s, { referral: `R${customerId}`, phone: "8455550199" });
    expect(n[0]).toBe(`Referral code R${customerId} (referred by Rivky Weiss): new customer discount $20; reward for the friend $25 (mark it on their customer page once booked).`);
    expect((await X.requestNotes(h.s, { referral: "R999999", phone: "8455550199" }))[0]).toMatch(/not a customer's code/);
    expect((await X.requestNotes(h.s, { referral: `R${customerId}`, phone: "(845) 555-0177" }))[0]).toMatch(/their own code/);
    expect(await X.requestNotes(h.s, { referral: "", phone: "8455550199" })).toEqual([]);
    h.s = { siteLoyaltyOn: true, siteLoyaltyPercent: "5", siteLoyaltyMinOrders: "2" };
    expect(await X.pastRentals("845-555-0177")).toEqual({ customerId, count: 2 }); // cancelled not counted
    expect(await X.requestNotes(h.s, { phone: "845-555-0177" })).toEqual(["Returning customer: 2 past rentals; loyalty discount 5% applies."]);
    expect(await X.requestNotes({ ...h.s, siteLoyaltyMinOrders: "3" }, { phone: "845-555-0177" })).toEqual([]);
    expect(await X.requestNotes({ ...h.s, siteLoyaltyPercent: "0" }, { phone: "845-555-0177" })).toEqual([]);
  });

  it("#10 coupon field: needs both switches; a real code is written for staff, a wrong or ended one says why", async () => {
    expect(SETTING_DEFAULTS.siteCouponFieldOn).toBe(false);
    expect(X.couponWords({ siteCouponFieldOn: true }, PREVIEW)).toBeNull(); // coupons Off: no field
    h.s = { siteCouponFieldOn: true, couponsOn: true, couponCodes: "SUMMER10 = 10%\nWELCOME = $25 until 2026-01-31" };
    expect(X.couponWords(h.s, PREVIEW)).toEqual(X.DRAFT_COUPON_WORDS);
    expect(X.couponWords(h.s, LIVE)).toBeNull();
    expect(X.DRAFT_COUPON_WORDS.field).toBe(titleCase(X.DRAFT_COUPON_WORDS.field));
    expect(await X.requestNotes(h.s, { coupon: " summer10 ", phone: "8455550199" }, "2026-12-04")).toEqual(["Coupon SUMMER10: 10% off. Apply it on the order."]);
    expect((await X.requestNotes(h.s, { coupon: "WELCOME", phone: "8455550199" }, "2026-12-04"))[0]).toMatch(/^Coupon "WELCOME": The coupon WELCOME ended on 2026-01-31\.$/);
    expect((await X.requestNotes(h.s, { coupon: "NOPE", phone: "8455550199" }, "2026-12-04"))[0]).toMatch(/There is no coupon NOPE/);
    expect(await X.requestNotes({ ...h.s, siteCouponFieldOn: false }, { coupon: "SUMMER10", phone: "8455550199" })).toEqual([]);
  });

  it("#13 join only a booked day; once per phone; a freed day shows for staff; the visitor is told only with words, box and choice", async () => {
    h.s = { siteWaitlistOn: true };
    const day = addDays(T, 10);
    await expect(X.joinWaitlist({ productId, date: day, name: "Chaya", phone: "8455550111" }, async () => "free")).rejects.toThrow("free");
    await expect(X.joinWaitlist({ productId, date: addDays(T, -1), name: "Chaya", phone: "8455550111" }, async () => "booked")).rejects.toThrow("bad");
    await expect(X.joinWaitlist({ productId, date: day, name: "Chaya", phone: "x" }, async () => "booked")).rejects.toThrow("bad");
    const a = await X.joinWaitlist({ productId, date: day, name: "Chaya", phone: "8455550111", consent: true }, async () => "booked");
    expect(await X.joinWaitlist({ productId, date: day, name: "Chaya", phone: "(845) 555-0111", consent: true }, async () => "booked")).toEqual({ id: a.id, again: true });
    expect(await X.runWaitlist(async () => "booked")).toMatchObject({ checked: 1, freed: 0 });
    expect(await X.runWaitlist(async () => "free")).toMatchObject({ freed: 1, told: 0 }); // staff only (default): nothing sent
    expect(h.sms).toEqual([]);
    expect((await X.openWaitlist())[0]).toMatchObject({ item: "Castle", date: day, freedAt: expect.any(String), told: null });
    h.s = { siteWaitlistOn: true, siteWaitlistNotify: "customer" };
    expect(await X.runWaitlist(async () => "free")).toMatchObject({ told: 0 }); // no Owner's words: nothing sent
    h.s.siteWaitlistTextWords = "Hi {name}, the {item} is free on {date}. Call {phone}.";
    expect(await X.runWaitlist(async () => "free")).toMatchObject({ told: 1 });
    expect(h.sms[0]).toMatch(/^Hi Chaya, the Castle is free on \w+day, \w+ \w+\. Call \(845\) 777-7585\.$/);
    expect(await X.runWaitlist(async () => "free")).toMatchObject({ told: 0 }); // once
    await X.joinWaitlist({ productId, date: day, name: "Esty", phone: "8455550122" }, async () => "booked"); // no box ticked
    expect(await X.runWaitlist(async () => "free")).toMatchObject({ freed: 1, told: 0 });
    expect(await X.runWaitlist(async () => "free", addDays(day, 1))).toMatchObject({ closed: 2 }); // after the day: closed, kept
    const kept = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "site_waitlist"), eq(schema.staffEntries.status, "closed")));
    expect(kept).toHaveLength(2);
    const t0 = Date.now();
    for (let i = 0; i < 5; i++) expect(X.waitlistAllowed("198.51.100.7", t0)).toBe(true);
    expect(X.waitlistAllowed("198.51.100.7", t0)).toBe(false);
  });

  it("the pages and wiring: fixed title, one H1, no uppercase; jobs listed; dashboard card only when on", () => {
    const page = readFileSync("src/app/waitlist/page.tsx", "utf8");
    expect(page.match(/<h1/g)).toHaveLength(1);
    expect(page).not.toMatch(/uppercase|Middletown/);
    expect(Object.values(FIXED_PAGE_TITLES)).toContain(/title: "([^"]+)"/.exec(page)![1]);
    const cron = readFileSync("src/app/api/cron/frequent/route.ts", "utf8");
    expect(cron).toContain("runQuoteReminders()");
    expect(cron).toContain("runWaitlist()");
    expect(readFileSync("src/app/admin/(app)/WaitlistCard.tsx", "utf8")).toContain("if (s.siteWaitlistOn !== true) return null;");
    expect(readFileSync("src/app/quote/actions.ts", "utf8")).toContain("requestNotes(s,");
    expect(readFileSync("src/components/site/ItemIdeas.tsx", "utf8")).toContain("data-waitlist-link");
  });
});
