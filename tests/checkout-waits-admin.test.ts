import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan 9A item 6 (Abraham, Dec 2, 2026): the checkout and payment questions' waits each editable (0 = the shared
 * checkout wait, 8 seconds), and what no key means on each: the terms tries, order texts (never yes), box 140 and the
 * card-or-link choice. Defaults = today.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { saveSetting } from "@/lib/settings";
import { ensureSession, getSession, updateSession } from "@/lib/ivr/session";
import { configDef } from "@/lib/config-registry";

const sid = "CAcheckout6";
const call = (action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550166" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const timeout = (xml: string) => xml.match(/<Gather [^>]*timeout="(\d+)"/)?.[1];
const text = (xml: string) => xml.replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const set = (k: string, v: string) => saveSetting(k as never, v as never, null, "test");
let o = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await ensureSession(sid, "+18455550166");
  const [order] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: "2027-03-10", pickupDate: "2027-03-11", holdExpiresAt: new Date(Date.now() + 3600_000), callSid: sid, totalCents: 20000, subtotalCents: 20000 } as never).returning();
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 1 }).returning();
  await db.insert(schema.orderItems).values({ orderId: order.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  await updateSession(sid, { orderId: order.id, data: { dayOrderIds: [order.id], phone: "+18455550166", name: "Sara Klein", address: "12 Forest Rd, Monroe, NY 10950" } });
  o = order.id;
});

describe("9A item 6: waits", () => {
  it("today every checkout question waits 8 seconds; each can have its own; 0 follows the shared wait", async () => {
    expect(timeout(await call("terms"))).toBe("8");
    expect(timeout(await call("pay-choice", {}, { o: String(o) }))).toBe("8");
    await set("timerTermsWait", "12");
    await set("timerCheckoutAnswer", "9");
    expect(timeout(await call("terms"))).toBe("12");
    expect(timeout(await call("pay-choice", {}, { o: String(o) }))).toBe("9");
    await set("timerTermsWait", "0");
    await set("timerCheckoutAnswer", "8");
  });
});

describe("9A item 6: what no key means", () => {
  it("terms: 2 tries today, then terms_required and the call ends; 3 from Admin", async () => {
    const end = text(await call("terms-answer", {}, { n: "1" }));
    expect(end).toContain(PROMPTS.terms_required.text.slice(0, 30));
    expect(end).toContain("<Hangup/>");
    await set("phoneTermsTries", "3");
    expect(redirect(await call("terms-answer", {}, { n: "1" }))).toBe("terms?n=2");
    expect(await call("terms-answer", {}, { n: "2" })).toContain("<Hangup/>");
    await set("phoneTermsTries", "2");
  });
  it("order texts: no key = no texts (today); repeat asks once more, then no; never yes", async () => {
    expect(redirect(await call("sms-consent-answer", {}, { none: "1" }))).not.toMatch(/^sms-consent/);
    expect((await getSession(sid))!.data.smsConsent).toBe("no");
    await set("phoneSmsConsentNoKey", "repeat");
    const again = text(await call("sms-consent-answer", {}, { none: "1" }));
    expect(again).toContain(PROMPTS.no_choice.text);
    expect(redirect(again)).toBe("sms-consent?n=1");
    expect(redirect(await call("sms-consent-answer", {}, { none: "1", n: "1" }))).not.toMatch(/^sms-consent/);
    expect((await getSession(sid))!.data.smsConsent).toBe("no");
    expect(configDef("phoneSmsConsentNoKey")!.choices).toEqual(["no", "repeat"]);
    await set("phoneSmsConsentNoKey", "no");
  });
  it("box 140: no key = the card (today) or the payment link", async () => {
    expect(redirect(await call("phonepay-option", {}, { o: String(o) }))).toBe(`phonepay-go?o=${o}&c=1`);
    await set("phoneCardOptionNoKey", "link");
    expect(redirect(await call("phonepay-option", {}, { o: String(o) }))).toBe(`paylink?o=${o}`);
    expect(redirect(await call("phonepay-option", { Digits: "0" }, { o: String(o) }))).toBe(`paylink?o=${o}`);
    await set("phoneCardOptionNoKey", "card");
  });
  it("box 140 itself: on silence Twilio falls through to the step's Redirect, which follows the same choice (Main's check)", () => {
    const src = readFileSync("src/lib/ivr/flow.ts", "utf8");
    // both places that play box 140 (phonepay-go, and star from the payment link offer) check the choice before the card
    const spots = src.split('url("phonepay-option", { o })').slice(1).map((x) => x.slice(0, 500));
    expect(spots).toHaveLength(2);
    for (const x of spots) expect(x).toMatch(/cardOptionNoKey === "link"\) return back\(vr, "paylink", \{ o \}\);\s+return back\(vr, "phonepay-go", \{ o, c: 1 \}\)/);
  });
  it("card or link: no key = the link (today) or the card; 2 is always the link", async () => {
    expect(redirect(await call("pay-choice-answer", {}, { o: String(o), none: "1" }))).toBe(`pay-done?o=${o}`);
    await set("phonePayChoiceNoKey", "card");
    expect(redirect(await call("pay-choice-answer", {}, { o: String(o), none: "1" }))).toBe(`phonepay-go?o=${o}`);
    expect(redirect(await call("pay-choice-answer", { Digits: "2" }, { o: String(o) }))).toBe(`pay-done?o=${o}`);
    await set("phonePayChoiceNoKey", "link");
  });
});
