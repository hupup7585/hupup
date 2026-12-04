import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* After-sale messages (Dec 4, 2026; Abraham's question parked, built around it): survey, add-on suggestion and referral
   invitation, each Off by default with draft words that are never sent until approved. A simulated run: nothing is
   sent while Off or a draft; never on Shabbos; consent and the offer rules decide who gets what; once per order. */
const sent = vi.hoisted(() => [] as { how: string; to: string; body: string; kind?: string; subject?: string; promo?: boolean }[]);
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  sendSms: async (to: string, body: string, o: { kind?: string }) => (sent.push({ how: "text", to, body, kind: o?.kind }), { sent: true }),
  sendEmail: async (to: string, subject: string, body: string, _a: unknown, o: { promo?: boolean }) => (sent.push({ how: "email", to, body, subject, promo: Boolean(o?.promo) }), { sent: true }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { afterSaleRules, referralCode, runAfterSale } from "@/lib/after-sale";
import { approvedAll } from "./helpers/approved-words";

const wed = new Date("2027-03-03T17:00:00Z"); // Wednesday noon Eastern
const sat = new Date("2027-03-06T17:00:00Z"); // Shabbos
const set = (k: string, v: unknown) => saveSetting(k as never, v as never, null);
const ids: Record<string, number> = {};
beforeAll(async () => {
  const [cat] = await db.insert(schema.categories).values({ name: "Bounce", slug: "bounce" } as never).returning();
  const [castle] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 30000, quantity: 3, active: true }).returning();
  const cust = async (name: string, phone: string, email: string, consent: boolean) => {
    const [c] = await db.insert(schema.customers).values({ name, phone, email }).returning();
    if (consent) await db.insert(schema.smsConsents).values({ customerId: c.id, phone, scope: "transactional", action: "opt_in", source: "keyword" });
    return c.id;
  };
  ids.yes = await cust("Yes Family", "+18455554101", "yes@example.com", true);
  ids.no = await cust("No Consent", "+18455554102", "no@example.com", false);
  ids.booker = await cust("Booker", "+18455554103", "book@example.com", false);
  // picked up 3 days before Wednesday
  for (const c of [ids.yes, ids.no]) await db.insert(schema.orders).values({ status: "PICKED_UP", channel: "POS", customerId: c, eventDate: "2027-02-27", pickupDate: "2027-02-28", totalCents: 1, paidCents: 1 });
  // booked 2 days before Wednesday, event 10 days away, with a Castle
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: ids.booker, eventDate: "2027-03-13", pickupDate: "2027-03-14", totalCents: 1, paidCents: 1, createdAt: new Date("2027-03-01T15:00:00Z") } as never).returning();
  ids.upsellOrder = o.id;
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: castle.id, qty: 1, unitPriceCents: 30000 });
});

describe("After-sale messages", () => {
  it("default: every switch Off and every word a draft; nothing is sent", async () => {
    const D = SETTING_DEFAULTS as Record<string, unknown>;
    for (const k of ["survey", "upsell", "referral"] as const) expect(afterSaleRules(D, k)).toMatchObject({ on: false, words: null, channel: "email" });
    const r = await runAfterSale(wed);
    expect([r.survey.skipped, r.upsell.skipped, r.referral.skipped]).toEqual(["switch off", "switch off", "switch off"]);
    expect(sent).toEqual([]);
  });
  it("switches On but words still a draft: nothing is sent", async () => {
    for (const k of ["Survey", "Upsell", "Referral"]) await set(`afterSale${k}On`, true);
    const r = await runAfterSale(wed);
    expect(r.survey.skipped).toBe("words not approved");
    expect(r.upsell.skipped).toBe("words not approved");
    expect(sent).toEqual([]);
  });
  it("the preview lists who would get each message, sending and recording nothing", async () => {
    const p = await runAfterSale(wed, { dryRun: true });
    expect(p.survey.due).toHaveLength(1); // only the customer with order-text consent
    expect(p.upsell.due).toEqual([]); // no offer rule yet
    expect(p.referral.due).toHaveLength(2);
    expect(sent).toEqual([]);
    expect(await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "aftersale.survey"))).toEqual([]);
  });
  it("survey words approved but {link} with no survey link: not sent", async () => {
    for (const [k, v] of Object.entries(approvedAll("afterSaleSurvey"))) await set(k, v);
    expect((await runAfterSale(wed)).survey.skipped).toBe("no survey link");
    await set("afterSaleSurveyLink", "https://forms.example.com/s");
  });
  it("never on Shabbos or Yom Tov", async () => {
    expect((await runAfterSale(sat)).survey.skipped).toBe("Shabbos or Yom Tov");
    expect(sent).toEqual([]);
  });
  it("survey: only the customer with order-text consent, by email, once per order", async () => {
    const r = await runAfterSale(wed);
    expect(r.survey.sent).toBe(1);
    expect(sent).toEqual([{ how: "email", to: "yes@example.com", subject: "How was your rental?", body: "Hup Up Attractions: Thank you for renting with us! How did your event go? Please tell us in a short survey: https://forms.example.com/s", promo: false }]);
    expect((await runAfterSale(new Date("2027-03-04T17:00:00Z"))).survey.sent).toBe(0);
    sent.length = 0;
  });
  it("referral: the customer's own code, as a promotion by text and email", async () => {
    for (const [k, v] of Object.entries(approvedAll("afterSaleReferral"))) await set(k, v);
    await set("afterSaleReferralChannel", "both");
    const r = await runAfterSale(wed);
    expect(r.referral.sent).toBe(2);
    const yes = sent.filter((s) => s.to === "+18455554101" || s.to === "yes@example.com");
    expect(yes.map((s) => s.how).sort()).toEqual(["email", "text"]);
    expect(yes.every((s) => s.body.includes(referralCode(ids.yes)))).toBe(true);
    expect(sent.find((s) => s.how === "text")?.kind).toBe("marketing");
    expect(sent.find((s) => s.how === "email")?.promo).toBe(true);
    sent.length = 0;
  });
  it("add-on suggestion: only with an offer rule for the order's items, while the event is 3 or more days away", async () => {
    for (const [k, v] of Object.entries(approvedAll("afterSaleUpsell"))) await set(k, v);
    expect((await runAfterSale(wed)).upsell.sent).toBe(0); // no rule
    await set("upsellRules", "Castle = Cotton Candy Machine");
    expect((await runAfterSale(wed)).upsell.sent).toBe(1);
    expect(sent[0].body).toContain("rent the Castle also add the Cotton Candy Machine");
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "aftersale.upsell"));
    expect(log.map((l) => l.entityId)).toEqual([String(ids.upsellOrder)]);
  });
  it("Admin: the Owner's page, its tile, the 3-hourly job and the words on New Plan Words", () => {
    expect(readFileSync("src/app/admin/(app)/owner-settings/after-sale/page.tsx", "utf8")).toContain('requireOwner("/admin/owner-settings/after-sale")');
    expect(readFileSync("src/lib/settings-tiles.ts", "utf8")).toContain('["/admin/owner-settings/after-sale", "After-Sale Messages"]');
    expect(readFileSync("src/app/api/cron/frequent/route.ts", "utf8")).toContain('runJob("After-sale messages (every 3 hours)"');
    const words = readFileSync("src/app/admin/(app)/owner-settings/new-plan-words/page.tsx", "utf8");
    for (const g of ["afterSaleSurvey", "afterSaleUpsell", "afterSaleReferral"]) expect(words).toContain(`["${g}",`);
  });
});
