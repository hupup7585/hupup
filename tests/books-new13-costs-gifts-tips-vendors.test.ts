import { describe, expect, it, vi } from "vitest";

/* New plan CR-B161, CR-B164, CR-B165, A100, A626, A833, A835 (approved Dec 3, 2026, 2:52 PM ET): each a Books Option,
   Off to start; nothing bought, sent, paid or deleted. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import * as C from "@/lib/books-service-costs";
import * as G from "@/lib/books-gift-cards";
import * as T from "@/lib/books-tips";
import * as V from "@/lib/books-vendors";
import { booksAlerts } from "@/lib/books-alerts";
import { salesTaxSummary } from "@/lib/books-reports";

const set = (k: string, v: string) => saveSetting(k as never, v as never);
const owner = { role: "owner", userId: null };

describe("CR-B161, CR-B164, CR-B165: usage alerts and cost packets", () => {
  it("off (today): nothing to save, no alerts", async () => {
    const [s] = await db.insert(schema.paidServices).values({ name: "Test Texts", monthlyCents: 2000, overage: "per text", cancellation: "any time" }).returning();
    await expect(C.saveMeter({ serviceId: s.id, unit: "texts", limit: 1000, baseCents: 0, perOrderCents: 0, freeOrders: 0, billedFor: "both", privacy: "" }, owner)).rejects.toThrow(/off/);
    expect(await C.usageAlerts("2026-12-15")).toEqual([]);
    expect(await booksAlerts("2026-12-15")).toBeNull();
  });

  it("on: alert at the highest level reached (50, 75, 90 by default), in the Books alerts; Owner only", async () => {
    await set("booksUsageAlerts", "on");
    const s = (await db.select().from(schema.paidServices)).find((x) => x.name === "Test Texts")!;
    await expect(C.saveMeter({ serviceId: s.id, unit: "texts", limit: 1000, baseCents: 0, perOrderCents: 0, freeOrders: 0, billedFor: "both", privacy: "" }, { role: "secretary", userId: null })).rejects.toThrow(/Only the Owner/);
    await C.saveMeter({ serviceId: s.id, unit: "texts", limit: 1000, baseCents: 2000, perOrderCents: 5, freeOrders: 100, billedFor: "production", privacy: "Message logs kept 400 days" }, owner);
    await C.recordUsage({ serviceId: s.id, month: "2026-12", used: 400, userId: null });
    expect(await C.usageAlerts("2026-12-15")).toEqual([]);
    await C.recordUsage({ serviceId: s.id, month: "2026-12", used: 780, userId: null });
    const a = await C.usageAlerts("2026-12-15");
    expect(a).toHaveLength(1);
    expect(a[0].label).toContain("78%");
    expect(a[0].label).toContain("alert at 75%");
    expect((await booksAlerts("2026-12-15"))!.map((x) => x.kind)).toEqual(["usage"]);
    await set("booksUsageAlertLevels", "60, 80");
    expect((await C.usageReport("2026-12"))[0].level).toBe(60);
    expect(C.parseLevels("50, 200").error).toBeTruthy();
    expect((await C.usageReport("2026-12"))[0].billedFor).toBe("production");
  });

  it("monthly usage review marked once by the Owner, logged", async () => {
    await expect(C.markReviewed("2026-12", { role: "manager", userId: null })).rejects.toThrow(/Owner/);
    await C.markReviewed("2026-12", owner);
    expect(await C.reviewedOn("2026-12")).toBeTruthy();
    await expect(C.markReviewed("2026-12", owner)).rejects.toThrow(/already/);
    expect((await db.select().from(schema.auditLog)).some((x) => x.action === "books.usage_review_done")).toBe(true);
  });

  it("cost packet: base fee plus the rate for each order over the free tier, at 100, 500 and 1,000 orders", async () => {
    const p = (await C.costPackets()).find((x) => x.privacy === "Message logs kept 400 days")!;
    expect(p.scenarios).toEqual([
      { orders: 100, cents: 2000 },
      { orders: 500, cents: 2000 + 400 * 5 },
      { orders: 1000, cents: 2000 + 900 * 5 },
    ]);
    // the Owner's order counts (Books Options, Cost Packet Order Counts)
    await set("booksCostScenarios", "200, 50");
    expect((await C.costPackets()).find((x) => x.privacy === "Message logs kept 400 days")!.scenarios).toEqual([{ orders: 50, cents: 2000 }, { orders: 200, cents: 2000 + 100 * 5 }]);
    expect(C.parseScenarios("10, 0").error).toBeTruthy();
    await set("booksCostScenarios", "");
    expect(p.overage).toBe("per text");
    expect(p.privacy).toBe("Message logs kept 400 days");
  });
});

describe("A100: gift cards taxed when used", () => {
  it("today: a gift card sold is in the sales tax report; taxed when used (accountant OK): left out and shown as still to be used", async () => {
    await db.insert(schema.bookEntries).values({ entryDate: "2026-11-05", kind: "income", category: "Gift Card Sale", amountCents: 5000, taxCents: 0, source: "manual" } as never);
    await db.insert(schema.bookEntries).values({ entryDate: "2026-11-06", kind: "income", category: "Rentals", amountCents: 3000, taxCents: 0, method: "gift_card", source: "manual" } as never);
    const before = await salesTaxSummary("2026-11-01", "2026-11-30", "paid");
    expect(before.exemptCents + before.taxableCents).toBe(8000);
    await set("booksGiftCards", "atRedemption");
    expect(await G.giftAtRedemption()).toBe(false); // needs the accountant's tick
    await set("booksOptionsAccountantOk", "booksGiftCards");
    expect(await G.giftAtRedemption()).toBe(true);
    const after = await salesTaxSummary("2026-11-01", "2026-11-30", "paid");
    expect(after.exemptCents + after.taxableCents).toBe(3000);
    expect(await G.giftCardBalance("2026-11-30")).toEqual({ soldCents: 5000, usedCents: 3000, voidedCents: 0, outstandingCents: 2000 });
  });

  it("deep audit: reads the real gift cards (issued, used, put back, voided) up to the day asked", async () => {
    const at = (d: string) => new Date(`${d}T15:00:00Z`);
    const [a] = await db.insert(schema.giftCards).values({ code: "AAAA-BBBB-CCC1", initialCents: 10000, balanceCents: 6000, createdAt: at("2026-12-01") } as never).returning();
    const [b] = await db.insert(schema.giftCards).values({ code: "AAAA-BBBB-CCC2", initialCents: 4000, balanceCents: 4000, status: "voided", createdAt: at("2026-12-01") } as never).returning();
    await db.insert(schema.giftCards).values({ code: "AAAA-BBBB-CCC3", initialCents: 9900, balanceCents: 9900, createdAt: at("2026-12-20") } as never);
    await db.insert(schema.giftCardUses).values([
      { giftCardId: a.id, cents: 5000, createdAt: at("2026-12-02") },
      { giftCardId: a.id, cents: -1000, note: "Put back", createdAt: at("2026-12-02") },
    ] as never);
    await db.insert(schema.auditLog).values({ action: "gift_card.voided", entityType: "gift_card", entityId: String(b.id), createdAt: at("2026-12-03") } as never);
    const manualSold = 5000;
    const manualUsed = 3000;
    const before = await G.giftCardBalance("2026-12-02");
    expect(before).toEqual({ soldCents: 14000 + manualSold, usedCents: 4000 + manualUsed, voidedCents: 0, outstandingCents: 10000 + manualSold - manualUsed });
    const after = await G.giftCardBalance("2026-12-03");
    expect(after.voidedCents).toBe(4000);
    expect(after.outstandingCents).toBe(6000 + manualSold - manualUsed);
  });
});

describe("A626: tip split (a report only)", () => {
  it("off (today): no report; evenly or to the delivery crew; a booking with nobody on it stays unassigned", async () => {
    expect(await T.tipSplitReport("2026-10-01", "2026-10-31")).toBeNull();
    const [d1] = await db.insert(schema.adminUsers).values({ name: "Driver A", phone: "+18455550201", role: "delivery" } as never).returning();
    const [d2] = await db.insert(schema.adminUsers).values({ name: "Driver B", phone: "+18455550202", role: "delivery" } as never).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "ADMIN", eventDate: "2026-10-10", pickupDate: "2026-10-11", subtotalCents: 0, deliveryDriverId: d1.id, pickupDriverId: d2.id } as never).returning();
    const [o2] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "ADMIN", eventDate: "2026-10-12", pickupDate: "2026-10-13", subtotalCents: 0 } as never).returning();
    await db.insert(schema.bookEntries).values({ entryDate: "2026-10-10", kind: "income", category: "Rentals", amountCents: 20001, tipCents: 1001, orderId: o.id, source: "order" } as never);
    await db.insert(schema.bookEntries).values({ entryDate: "2026-10-12", kind: "income", category: "Rentals", amountCents: 10500, tipCents: 500, orderId: o2.id, source: "order" } as never);
    // the Books Option chooses the mode; empty (today) shows nothing; an unknown value counts as empty
    expect(await T.tipSplitMode()).toBe("");
    await set("booksTipSplit", "even");
    expect(await T.tipSplitMode()).toBe("even");
    expect((await T.tipSplitReport("2026-10-01", "2026-10-31"))!.mode).toBe("even");
    await set("booksTipSplit", "delivery");
    expect((await T.tipSplitReport("2026-10-01", "2026-10-31"))!.mode).toBe("delivery");
    await set("booksTipSplit", "");
    expect(await T.tipSplitReport("2026-10-01", "2026-10-31")).toBeNull();
    const even = (await T.tipSplitReport("2026-10-01", "2026-10-31", "even"))!;
    expect(even.rows.map((r) => [r.name, r.cents])).toEqual([["Driver A", 501], ["Driver B", 500]]);
    expect(even.unassignedCents).toBe(500);
    expect(even.totalCents).toBe(1501);
    const del = (await T.tipSplitReport("2026-10-01", "2026-10-31", "delivery"))!;
    expect(del.rows.map((r) => [r.name, r.cents])).toEqual([["Driver A", 1001]]);
    expect([...T.splitCents(-3, [1, 2]).values()]).toEqual([-2, -1]);
  });
});

describe("A833, A835: vendor contracts and email templates", () => {
  it("off (today) refused; contracts kept, ending soon listed, ending keeps them", async () => {
    const c = { vendor: "Tent Co", covers: "Tent cleaning", startsOn: "2026-01-01", endsOn: "2026-12-31", cents: 120000, renewal: "Yearly", notes: "" };
    await expect(V.addContract(c, null)).rejects.toThrow(/off/);
    await set("booksVendorContracts", "on");
    const r = await V.addContract(c, null);
    await expect(V.addContract({ ...c, endsOn: "2025-01-01" }, null)).rejects.toThrow(/before the start/);
    expect((await V.contractsEndingSoon("2026-12-10")).map((x) => x.id)).toEqual([r.id]);
    expect(await V.contractsEndingSoon("2026-10-01")).toEqual([]);
    // the Owner's window (Books Options, Contract Reminder Days): 100 days ahead lists it from late September
    await set("booksContractRemindDays", "100");
    expect((await V.contractsEndingSoon("2026-10-01")).map((x) => x.id)).toEqual([r.id]);
    await set("booksContractRemindDays", "");
    await V.endContract(r.id, null);
    expect(await V.contractsEndingSoon("2026-12-10")).toEqual([]);
    expect(await V.listContracts()).toHaveLength(1);
  });

  it("templates: the Owner's words filled in, opened as a mail link; nothing is sent", async () => {
    await expect(V.saveTemplate({ name: "Order", subject: "Order for {vendor}", body: "Hi {vendor}" }, null)).rejects.toThrow(/off/);
    await set("booksVendorEmails", "on");
    const id = await V.saveTemplate({ name: "Order", subject: "Order for {vendor}", body: "Hi {vendor}, from {business} on {date}." }, null);
    const [t] = await V.listTemplates();
    const f = V.fillTemplate(t.details as { subject: string; body: string }, { vendor: "Tent Co", date: "2026-12-03", business: "Hup Up Attractions", to: "orders@tentco.example" });
    expect(f.body).toBe("Hi Tent Co, from Hup Up Attractions on 2026-12-03.");
    expect(f.mailto.startsWith("mailto:orders@tentco.example?subject=Order%20for%20Tent%20Co")).toBe(true);
    expect(V.fillTemplate(t.details as { subject: string; body: string }, { vendor: "X", date: "", business: "", to: "bad address" }).mailto.startsWith("mailto:?")).toBe(true);
    await V.retireTemplate(id, null);
    expect(await V.listTemplates()).toEqual([]);
  });
});

describe("A100 audit: the New York day in summer time", () => {
  it("a card issued at 12:30 AM on a July morning counts on that day, not the evening before", async () => {
    await db.insert(schema.giftCards).values({ code: "SUMM-ERTI-ME01", initialCents: 700, balanceCents: 700, createdAt: new Date("2027-07-02T04:30:00Z") } as never);
    const july1 = await G.giftCardBalance("2027-07-01");
    const july2 = await G.giftCardBalance("2027-07-02");
    expect(july2.soldCents - july1.soldCents).toBe(700);
  });
});

describe("A100 audit: possibly counted twice (read only, for the accountant's question)", () => {
  it("a card issued and Gift Card Sale money in of the same amount on the same New York day; nothing changed", async () => {
    await db.insert(schema.giftCards).values({ code: "TWIC-ECOU-NT01", initialCents: 2500, balanceCents: 2500, createdAt: new Date("2027-08-03T01:00:00Z") } as never); // Aug 2, 9 PM in New York
    await db.insert(schema.bookEntries).values({ entryDate: "2027-08-02", kind: "income", category: "Gift Card Sale", amountCents: 2500, taxCents: 0, source: "manual" } as never);
    await db.insert(schema.bookEntries).values({ entryDate: "2027-08-02", kind: "income", category: "Gift Card Sale", amountCents: 9999, taxCents: 0, source: "manual" } as never); // another amount: no match
    const before = (await db.select().from(schema.bookEntries)).length;
    const t = await G.possibleDoubleCounts("2027-08-31");
    expect(t.filter((x) => x.code === "TWIC-ECOU-NT01")).toEqual([expect.objectContaining({ day: "2027-08-02", cents: 2500 })]);
    expect(t.some((x) => x.cents === 9999)).toBe(false);
    expect(await G.possibleDoubleCounts("2027-08-01")).not.toContainEqual(expect.objectContaining({ code: "TWIC-ECOU-NT01" }));
    expect((await db.select().from(schema.bookEntries)).length).toBe(before);
  });
});

describe("A100 audit: Gift Cards Sold Counted From (Books Option, needs the accountant's tick)", () => {
  it("both (today); only cards from Payments leaves out the typed-in Gift Card Sale money", async () => {
    const both = await G.giftCardBalance("2027-08-31");
    await set("booksGiftSoldFrom", "payments");
    expect((await G.giftCardBalance("2027-08-31")).soldCents).toBe(both.soldCents); // no accountant tick yet: as today
    await set("booksOptionsAccountantOk", "booksGiftCards, booksGiftSoldFrom");
    const typed = (await db.select().from(schema.bookEntries)).filter((e) => e.kind === "income" && G.isGiftSale(e) && e.entryDate <= "2027-08-31").reduce((t, e) => t + e.amountCents, 0);
    expect(typed).toBeGreaterThan(0);
    expect((await G.giftCardBalance("2027-08-31")).soldCents).toBe(both.soldCents - typed);
    await set("booksGiftSoldFrom", "");
    expect((await G.giftCardBalance("2027-08-31")).soldCents).toBe(both.soldCents);
  });
});

