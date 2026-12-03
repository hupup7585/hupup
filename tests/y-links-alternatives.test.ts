import { afterAll, describe, expect, it, vi } from "vitest";

/*
 * Abraham's decided Payments list, sections B (holds and payment links), items Y23 to Y34 (Dec 3, 2026): each
 * alternative he named is an Admin option that starts at today's behavior. Default = today; each alternative works.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { readFileSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, saveSetting, getSettings } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import * as Y from "@/lib/pay-alternatives";
import { holdRefusedLinkForShabbes, paymentsClosed } from "@/lib/payments-closed";
import { handleVoice } from "@/lib/ivr/flow";

const D = SETTING_DEFAULTS as Record<string, unknown>;
const set = (k: string, v: unknown) => saveSetting(k as never, v as never, null, "test");
const S = async () => (await getSettings()) as Record<string, unknown>;
const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const PINNED = process.env.HUP_CALENDAR_NOW;
afterAll(() => void (process.env.HUP_CALENDAR_NOW = PINNED));

describe("defaults are today's behavior, every option in Admin (group Payments)", () => {
  it("defaults", () => {
    expect([D.websiteLinkHoldMinutes, D.payLinkReopenRule, D.payReopenHolidayOverrides, D.payRefusedShabbesOrder]).toEqual(["", "q21", "", "payAfter"]);
    // Main, Dec 3, 2026: Y26 is folded into payLinkReopenRule (one switch, through the phone guard)
    expect((D as Record<string, unknown>).payReopenMode).toBeUndefined();
    expect([D.payLinkNumberAfterPayment, D.payLinkNoNumberTextDraft, D.payLinkNoNumberSubjectDraft, D.payLinkStarMainMenu]).toEqual([false, "", "", false]);
    expect([D.payLinkPrefillSkip, D.payLinkBillingBox, D.paidPendingPage, D.paidPendingWordsDraft]).toEqual(["", "unchecked", false, ""]);
    // the inventory's two defaults stay as they are
    expect([D.linkPayVoidPhoneCharges, D.payDeclineMinutes]).toEqual([false, "10"]);
    for (const k of ["websiteLinkHoldMinutes", "payLinkReopenRule", "payReopenHolidayOverrides", "payRefusedShabbesOrder", "payLinkNumberAfterPayment", "payLinkNoNumberTextDraft", "payLinkNoNumberSubjectDraft", "payLinkStarMainMenu", "payLinkPrefillSkip", "payLinkBillingBox", "paidPendingPage", "paidPendingWordsDraft"])
      expect(configDef(k), k).toMatchObject({ mode: "edit", group: "Payments" });
    expect(configDef("payReopenMode")).toBeFalsy();
    expect(configDef("payLinkBillingBox")!.choices).toEqual(["unchecked", "prechecked", "hidden"]);
    expect(configDef("payRefusedShabbesOrder")!.choices).toEqual(["payAfter", "cancel"]);
  });
});

describe("Y23: website payment link hold", () => {
  const holdFor = { phone: 10, admin: 25 };
  it("blank (default): a website order uses the phone hold, as today; phone and Admin links never change", async () => {
    expect(Y.websiteLinkHold(await S())).toBeNull();
    expect(Y.holdMinutesFor({ channel: "WEB" }, { ...holdFor, website: null }, "phone")).toBe(10);
    expect(Y.holdMinutesFor({ channel: "POS" }, { ...holdFor, website: null }, "admin")).toBe(25);
  });
  it("a number: website links hold that many minutes; a link sent by the phone or Admin keeps its own", () => {
    const s = { websiteLinkHoldMinutes: "30" };
    expect(Y.websiteLinkHold(s)).toBe(30);
    expect(Y.holdMinutesFor({ channel: "WEB" }, { ...holdFor, website: 30 }, "phone")).toBe(30);
    expect(Y.holdMinutesFor({ channel: "WEB", linkHoldKind: "admin" }, { ...holdFor, website: 30 }, "admin")).toBe(25);
    expect(Y.holdMinutesFor({ channel: "PHONE" }, { ...holdFor, website: 30 }, "phone")).toBe(10);
    expect(Y.websiteLinkHold({ websiteLinkHoldMinutes: "1" })).toBeNull(); // below the lowest (2): as today
    expect(configDef("websiteLinkHoldMinutes")!.rule!("1")).toBeTruthy();
    expect(configDef("websiteLinkHoldMinutes")!.rule!("")).toBeNull();
  });
  it("used where a link's hold is set again", () => {
    const src = readFileSync("src/lib/late-payment.ts", "utf8");
    expect(src.match(/holdMinutesFor\(/g)?.length).toBe(2);
  });
});

describe("Y26: reopen at the next business morning; per-holiday override", () => {
  const shabbos = new Date("2026-12-05T17:00:00Z"); // Saturday December 5, 2026, noon Eastern
  it("window (default): reopens Saturday night for the Admin window (two hours), with the Shabbos notice", async () => {
    const c = (await paymentsClosed(shabbos))!;
    expect(day(c.reopens!)).toBe("2026-12-05");
    expect(c.until!.getTime() - c.reopens!.getTime()).toBe(120 * 60_000);
    expect(c.lines.join(" ")).toMatch(/Mutze Shabbos/);
  });
  it("next_working_day: reopens at Sunday's first customer service opening, same window; no Mutze Shabbos words", async () => {
    const before = (await paymentsClosed(shabbos))!;
    await set("payLinkReopenRule", "next_working_day");
    const c = (await paymentsClosed(shabbos))!;
    expect(day(c.reopens!)).toBe("2026-12-06");
    expect(c.reopens!.getTime()).toBeGreaterThan(before.reopens!.getTime());
    expect(c.until!.getTime() - c.reopens!.getTime()).toBe(120 * 60_000);
    expect(c.lines.join(" ")).not.toMatch(/Mutze Shabbos/);
    expect(await paymentsClosed(new Date(before.reopens!.getTime() + 60_000))).not.toBeNull(); // Saturday night still closed
    expect(await paymentsClosed(c.reopens!)).toBeNull();
    await set("payLinkReopenRule", "q21");
  });
  it("per-holiday lines do nothing under q21 (today: the phone's approved line says two hours after Shabbes)", async () => {
    await set("payReopenHolidayOverrides", "Shabbos = 180");
    const q = (await paymentsClosed(shabbos))!;
    expect(q.until!.getTime() - q.reopens!.getTime()).toBe(120 * 60_000);
    expect(day(q.reopens!)).toBe("2026-12-05");
    await set("payReopenHolidayOverrides", "");
  });
  it("next_working_day + per-holiday line: Shabbos = 180 gives Saturday night with three hours; another holiday's line changes nothing", async () => {
    await set("payLinkReopenRule", "next_working_day");
    await set("payReopenHolidayOverrides", "Pesach = nextMorning");
    const a = (await paymentsClosed(shabbos))!;
    expect(a.until!.getTime() - a.reopens!.getTime()).toBe(120 * 60_000);
    await set("payReopenHolidayOverrides", "Shabbos = 180");
    const b = (await paymentsClosed(shabbos))!;
    expect(b.until!.getTime() - b.reopens!.getTime()).toBe(180 * 60_000);
    expect(day(b.reopens!)).toBe("2026-12-05");
    await set("payReopenHolidayOverrides", "Shabbos = nextMorning");
    expect(day((await paymentsClosed(shabbos))!.reopens!)).toBe("2026-12-06");
    await set("payReopenHolidayOverrides", "");
    await set("payLinkReopenRule", "q21");
  });
  it("parsing and the Admin check", () => {
    expect(Y.parseHolidayOverrides("Pesach = nextMorning\nShavuot = 180\nbad line\nSukkot = 5")).toEqual([
      { name: "Pesach", rule: { nextMorning: true, minutes: null } },
      { name: "Shavuot", rule: { nextMorning: false, minutes: 180 } },
    ]);
    expect(Y.holidayOverridesRule("Pesach = 5")).toBeTruthy();
    expect(Y.holidayOverridesRule("")).toBeNull();
    expect(Y.reopenRuleFor({}, ["Shabbes"])).toEqual({ nextMorning: false, minutes: null });
    expect(Y.reopenRuleFor({ payReopenHolidayOverrides: "Shabbos = 180" }, ["Shabbes"])).toEqual({ nextMorning: false, minutes: null });
    expect(Y.reopenRuleFor({ payLinkReopenRule: "next_working_day", payReopenHolidayOverrides: "Shabbos = 180" }, ["Shabbes"])).toEqual({ nextMorning: false, minutes: 180 });
  });
});

describe("Y28: a Friday order refused for Shabbos", () => {
  const refusedAt = new Date("2026-12-05T17:00:00Z");
  const refusals = async (id: number) => db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "pay.link_refused_shabbes"), eq(schema.auditLog.entityId, String(id))));
  it("payAfter (default): the pay page's refusal holds the items to the end of the window and is remembered", async () => {
    const c = (await paymentsClosed(refusedAt))!;
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-12-07", pickupDate: "2026-12-08", holdExpiresAt: new Date(refusedAt.getTime() + 5 * 60_000) }).returning();
    await holdRefusedLinkForShabbes([o.id], c.until!, refusedAt, "payPage");
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].holdExpiresAt!.getTime()).toBe(c.until!.getTime());
    expect(await refusals(o.id)).toHaveLength(1);
  });
  it("cancel: the pay page's refusal holds nothing and is not remembered (the hold ends as usual); other callers unchanged", async () => {
    await set("payRefusedShabbesOrder", "cancel");
    const c = (await paymentsClosed(refusedAt))!;
    const end = new Date(refusedAt.getTime() + 5 * 60_000);
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-12-07", pickupDate: "2026-12-08", holdExpiresAt: end }).returning();
    await holdRefusedLinkForShabbes([o.id], c.until!, refusedAt, "payPage");
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0].holdExpiresAt!.getTime()).toBe(end.getTime());
    expect(await refusals(o.id)).toHaveLength(0);
    await holdRefusedLinkForShabbes([o.id], c.until!, refusedAt); // the phone closing line keeps its own rule
    expect(await refusals(o.id)).toHaveLength(1);
    await set("payRefusedShabbesOrder", "payAfter");
  });
  it("the pay page and its button pass where they come from", () => {
    expect(readFileSync("src/app/pay/[orderId]/page.tsx", "utf8")).toContain('closed.until, new Date(), "payPage")');
    expect(readFileSync("src/app/pay/[orderId]/actions.ts", "utf8")).toContain('closed.until, new Date(), "payPage")');
  });
});

describe("Y29: order number only after payment (draft words)", () => {
  it("Off (default), or On with the drafts empty: today's text and subject", () => {
    expect(Y.noNumberDrafts({})).toEqual({ text: null, subject: null });
    expect(Y.noNumberDrafts({ payLinkNumberAfterPayment: true })).toEqual({ text: null, subject: null });
    expect(Y.noNumberDrafts({ payLinkNumberAfterPayment: false, payLinkNoNumberTextDraft: "Pay {total}: {link}" })).toEqual({ text: null, subject: null });
  });
  it("On with the drafts filled in: the words without the number", () => {
    const d = Y.noNumberDrafts({ payLinkNumberAfterPayment: true, payLinkNoNumberTextDraft: "Pay {total}: {link}", payLinkNoNumberSubjectDraft: "Your payment link" });
    expect(d).toEqual({ text: "Pay {total}: {link}", subject: "Your payment link" });
    expect(Y.fillParts(d.text!, { total: "$10.00", link: "https://x/p/1" })).toBe("Pay $10.00: https://x/p/1");
    expect(configDef("payLinkNoNumberTextDraft")!.rule!("Order {number} {link}")).toBeTruthy();
    expect(configDef("payLinkNoNumberTextDraft")!.wording).toBe(true);
  });
  it("the phone link uses it", () => {
    const src = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(src).toContain("noNumber.text ? fillParts(noNumber.text");
    expect(src).toContain('noNumber.subject ?? promptText(ctx.prompts, "msg_payment_link_subject"');
  });
});

describe("Y30: payment-link menu star", () => {
  const call = (body: Record<string, string>) => handleVoice({ action: "paylink-choice", query: new URLSearchParams("o=12"), body: { CallSid: "CAy30", ...body }, callSid: "CAy30", from: "+18455550191" });
  const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
  it("Off (default): star goes back to the card payment offer, as today", async () => {
    process.env.PUBLIC_BASE_URL = "https://hupup.example";
    process.env.SOLA_PHONEPAY_PIN = "4321";
    delete process.env.HUP_CALENDAR_NOW;
    process.env.HUP_CALENDAR_NOW = "2027-01-12T17:00:00Z"; // a Tuesday
    const xml = await call({ Digits: "*" });
    expect(xml).toContain("phonepay-option?o=12");
  });
  it("On: star goes to the main menu, no new words", async () => {
    await set("payLinkStarMainMenu", true);
    const xml = await call({ Digits: "*" });
    expect(redirect(xml)).toBe("menu");
    expect(xml).not.toContain("<Say");
    expect(redirect(await call({ Digits: "1" }))).toBe("tx-which?p=pay&o=12"); // other keys unchanged
    await set("payLinkStarMainMenu", false);
  });
});

describe("Y32: prefill off per field", () => {
  const p = { name: "Sara Klein", firstName: "Sara", lastName: "Klein", email: "s@example.test", phone: "+18455550100", street: "1 Main St", city: "Monroe", state: "NY", zip: "10950", description: "Order #1077: 1 x Castle" };
  it("blank (default): everything prefilled, as today", () => {
    expect(Y.trimPrefill(p, {})).toEqual(p);
    expect(Y.trimPrefill(p, { payLinkPrefillSkip: "" })).toBe(p);
  });
  it("named fields are left blank; address takes street, city, state and zip; name takes its parts", () => {
    expect(Y.trimPrefill(p, { payLinkPrefillSkip: "email, address" })).toEqual({ name: "Sara Klein", firstName: "Sara", lastName: "Klein", phone: "+18455550100", description: "Order #1077: 1 x Castle" });
    expect(Object.keys(Y.trimPrefill(p, { payLinkPrefillSkip: "name" }))).not.toContain("firstName");
    expect(Y.prefillSkipRule("email, card")).toBeTruthy();
    expect(Y.prefillSkipRule("email, address, zip")).toBeNull();
  });
  it("the secure card page link leaves the named fields out (never card data); no list = as today", async () => {
    process.env.SOLA_PAYMENTSITE_NAME = "hupuptest";
    process.env.AUTH_SECRET ??= "test-secret-for-pay-links-0123456789";
    const { paymentLink } = await import("@/lib/sola");
    const today = new URL(paymentLink({ orderId: 77, amountCents: 1000, prefill: p })!);
    expect(today.searchParams.get("xEmail")).toBe("s@example.test");
    expect(new URL(paymentLink({ orderId: 77, amountCents: 1000, prefill: p, prefillSkip: "" })!).toString()).toBe(today.toString());
    const off = new URL(paymentLink({ orderId: 77, amountCents: 1000, prefill: p, prefillSkip: "email, zip" })!);
    expect(off.searchParams.get("xEmail")).toBeNull();
    expect(off.searchParams.get("xBillZip")).toBeNull();
    expect(off.searchParams.get("xBillCity")).toBe("Monroe");
  });
  it("only the customer's payment link uses it", () => {
    expect(readFileSync("src/app/pay/[orderId]/page.tsx", "utf8")).toContain("prefillSkip: (await getSettings()).payLinkPrefillSkip");
    expect(readFileSync("src/app/pay/[orderId]/actions.ts", "utf8")).toContain(".payLinkPrefillSkip");
  });
});

describe("Y33: the pay link's billing box", () => {
  it("unchecked (default, today); prechecked; hidden (Sola asks, as unticked)", () => {
    expect(Y.billingBoxMode({})).toBe("unchecked");
    expect(Y.billingBoxMode({ payLinkBillingBox: "prechecked" })).toBe("prechecked");
    expect(Y.billingBoxMode({ payLinkBillingBox: "hidden" })).toBe("hidden");
    const form = readFileSync("src/app/pay/[orderId]/PayForm.tsx", "utf8");
    expect(form).toContain('billingBox = "unchecked"');
    expect(form).toContain('useState(billingBox === "prechecked")');
    expect(form).toContain('const deliveryAddress = billingBox === "hidden" ? null : givenAddress;');
  });
});

describe("Y34: a waiting page before Sola's approval is recorded (draft words)", () => {
  it("Off (default), or On with no words: today's page", () => {
    expect(Y.paidPendingWords({}, "Order #1077")).toBeNull();
    expect(Y.paidPendingWords({ paidPendingPage: true, paidPendingWordsDraft: "" }, "Order #1077")).toBeNull();
    expect(Y.paidPendingWords({ paidPendingPage: false, paidPendingWordsDraft: "Waiting {order}" }, "Order #1077")).toBeNull();
  });
  it("On with words: the words show, {order} filled in", () => {
    expect(Y.paidPendingWords({ paidPendingPage: true, paidPendingWordsDraft: "{order} is waiting for the bank." }, "Order #1077")).toBe("Order #1077 is waiting for the bank.");
    expect(readFileSync("src/app/paid/page.tsx", "utf8")).toContain("data-paid-pending");
  });
});
