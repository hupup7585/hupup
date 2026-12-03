import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Main's proof task, part 1 (Dec 3, 2026): rows that were MISSING, built behind Owner switches that start Off (today's
 * behavior stays the default). See docs/proof/main-proof-1.md.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 0, kind: "area" }) }));

import { existsSync, readFileSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { reserveItem } from "@/lib/services/orders";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";
import { editLockHolder, editLockOn, noteEditOpened } from "@/lib/edit-order";
import { allowedUnitStatuses, extraUnitStatusesOn, stockStatus, STOCK_STATUSES } from "@/lib/stock-statuses";
import { setUnitStatus } from "@/lib/units";
import { lineRuleTargets, parseCustomerPrices, parseDurationRules, type RuleLine } from "@/lib/rule-types/line-prices";
import * as rp from "@/lib/record-profiles";
import { lineTaxSnapshot } from "@/lib/line-tax-snapshot";

const D = SETTING_DEFAULTS as Record<string, unknown>;
let castle = 0;
let slide = 0;
let leah = 0;
let sara = 0;
let cust = 0;
let district = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle Bounce House", priceCents: 15000, quantity: 2, active: true }).returning())[0].id;
  slide = (await db.insert(schema.products).values({ categoryId: c.id, name: "Water Slide", priceCents: 15000, quantity: 2, active: true }).returning())[0].id;
  leah = (await db.insert(schema.adminUsers).values({ name: "Leah", phone: "+18455550101", role: "secretary" }).returning())[0].id;
  sara = (await db.insert(schema.adminUsers).values({ name: "Sara", phone: "+18455550102", role: "secretary" }).returning())[0].id;
  cust = (await db.insert(schema.customers).values({ name: "Monroe School", phone: "+18455550199", customerType: "School" }).returning())[0].id;
  district = (await db.insert(schema.customers).values({ name: "School District", phone: "+18455550198" }).returning())[0].id;
});

const NEW = ["editLockOn", "extraUnitStatusesOn", "customerProfileExtrasOn", "orgBillingDetailsOn", "venueDetailsOn", "lineTaxSnapshotOn"];

describe("Main proof part 1: the new switches", () => {
  it("each starts Off, is in All Settings with a Title Case label and an explanation", () => {
    for (const k of NEW) {
      expect(D[k], k).toBe(false);
      expect(configDef(k)?.mode, k).toBe("edit");
      expect(CONFIG_EXPLANATIONS[k as keyof typeof CONFIG_EXPLANATIONS], k).toBeTruthy();
    }
    expect(D.referralSourceList).toBe("");
  });
});

// Consolidation (Dec 3, 2026): the lock option is Main proof 4's editLockOn (A325, with the Locked notice on Edit
// Order); Main proof 1's orderEditLockOn was the same feature and was removed. These rows now prove that one.
describe("WF-105 / CR-B36 / D-6: the lock option (editLockOn) beside today's warning", () => {
  it("Off by default; On: the first to open holds it, the second is refused until the first saves or 15 minutes pass", async () => {
    expect(editLockOn(D)).toBe(false);
    expect(editLockOn({ editLockOn: true })).toBe(true);
    expect("orderEditLockOn" in D).toBe(false);
    const r = await reserveItem({ orderId: null, productId: castle, qty: 1, eventDate: "2027-09-06", channel: "POS", status: "CONFIRMED" });
    if (!r.ok) throw new Error("not booked");
    const id = r.orderId;
    await db.update(schema.orders).set({ updatedAt: new Date("2020-01-01T12:00:00Z") }).where(eq(schema.orders.id, id));
    const t0 = new Date(Date.now() - 60_000);
    await noteEditOpened(id, leah, t0);
    await noteEditOpened(id, sara, new Date(t0.getTime() + 10_000));
    expect((await editLockHolder(id, sara))?.name).toBe("Leah");
    expect(await editLockHolder(id, leah)).toBeNull();
    // Leah saves: the lock is gone
    await db.update(schema.orders).set({ updatedAt: new Date() }).where(eq(schema.orders.id, id));
    expect(await editLockHolder(id, sara)).toBeNull();
    // 15 minutes later nobody holds it
    const r2 = await reserveItem({ orderId: null, productId: castle, qty: 1, eventDate: "2027-09-07", channel: "POS", status: "CONFIRMED" });
    if (!r2.ok) throw new Error("not booked");
    await db.update(schema.orders).set({ updatedAt: new Date("2020-01-01T12:00:00Z") }).where(eq(schema.orders.id, r2.orderId));
    const old = new Date(Date.now() - 20 * 60_000);
    await noteEditOpened(r2.orderId, leah, old);
    await noteEditOpened(r2.orderId, sara, new Date(old.getTime() + 1000));
    expect(await editLockHolder(r2.orderId, sara)).toBeNull();
  });

  it("Edit Order checks the lock only while the switch is on, and the page records the opens for it", () => {
    const act = readFileSync("src/app/admin/(app)/pos/edit-actions.ts", "utf8");
    expect(act).toMatch(/if \(EO\.editLockOn\(editSt\)\) \{\s*const locked = await EO\.editLockRefusal\(/);
    const page = readFileSync("src/app/admin/(app)/pos/page.tsx", "utf8");
    expect(page).toContain("editing && (editPresenceOn(editSt) || lockOn) ? await noteEditOpened(");
  });
});

describe("WF-109: the document's stock statuses", () => {
  it("Off: today's five unit statuses; On: Cleaning and Retired too", () => {
    expect(extraUnitStatusesOn(D)).toBe(false);
    expect(allowedUnitStatuses(D)).toEqual(["available", "maintenance", "damaged", "missing", "unavailable"]);
    expect(allowedUnitStatuses({ extraUnitStatusesOn: true })).toEqual(["available", "maintenance", "damaged", "missing", "unavailable", "cleaning", "retired"]);
  });

  it("every one of the eleven words is reached", () => {
    const got = new Set([
      stockStatus({ unitStatus: "available" }),
      stockStatus({ unitStatus: "available", order: { status: "HOLD" } }),
      stockStatus({ unitStatus: "available", order: { status: "CONFIRMED" } }),
      stockStatus({ unitStatus: "available", order: { status: "CONFIRMED" }, deliveryStep: "loaded" }),
      stockStatus({ unitStatus: "available", order: { status: "DELIVERED" } }),
      stockStatus({ unitStatus: "available", awaitingInspection: true }),
      stockStatus({ unitStatus: "cleaning" }),
      stockStatus({ unitStatus: "maintenance" }),
      stockStatus({ unitStatus: "damaged" }),
      stockStatus({ unitStatus: "missing" }),
      stockStatus({ unitStatus: "retired" }),
    ]);
    expect([...got].sort()).toEqual([...STOCK_STATUSES].sort());
    expect(stockStatus({ unitStatus: "available", order: { status: "PENDING_PAYMENT", paidCents: 0 } })).toBe("held");
    expect(stockStatus({ unitStatus: "available", order: { status: "PENDING_PAYMENT", paidCents: 5000 } })).toBe("reserved");
    expect(stockStatus({ unitStatus: "unavailable" })).toBe("unavailable");
  });

  it("a Retired or Cleaning unit is out of stock, with its history kept", async () => {
    const [u] = await db.insert(schema.equipmentUnits).values({ productId: castle, code: "CASTLE-91" }).returning();
    await setUnitStatus(u.id, "retired" as never, "Torn beyond repair", { userId: null, role: "owner" });
    const [n] = await db.select().from(schema.products).where(eq(schema.products.id, castle));
    expect(n.quantity).toBe(0);
    const h = await db.select().from(schema.unitStatusHistory).where(eq(schema.unitStatusHistory.unitId, u.id));
    expect(h.map((x) => x.toStatus)).toContain("retired");
    const act = readFileSync("src/app/admin/(app)/units/actions.ts", "utf8");
    expect(act).toMatch(/allowedUnitStatuses\(st\)\.includes\(status\)/);
  });
});

describe("WF-121: more price rule types (weekday runs in durationPricingOn, customer type in rateRulesOn, all Off)", () => {
  const line: RuleLine = { key: 1, productId: 5, name: "Castle Bounce House", category: "Bounce Houses", qty: 1, unitPriceCents: 10000 };
  it("weekend and weekday prices as a run of weekdays", () => {
    const { rules, problem } = parseDurationRules("Friday to Sunday = 110%\nMonday to Thursday = 90%");
    expect(problem).toBeNull();
    expect(rules[0].when).toEqual({ kind: "days", days: [5, 6, 0] });
    const s = { durationPricingOn: true, durationPriceRules: "Friday to Sunday = 110%\nMonday to Thursday = 90%" };
    expect(lineRuleTargets([line], { eventDate: "2027-09-05", phone: null }, s, () => null).get(1)?.cents).toBe(11000); // Sunday
    expect(lineRuleTargets([line], { eventDate: "2027-09-07", phone: null }, s, () => null).get(1)?.cents).toBe(9000); // Tuesday
    expect(lineRuleTargets([line], { eventDate: "2027-09-05", phone: null }, { ...s, durationPricingOn: false }, () => null).size).toBe(0);
    expect(parseDurationRules("Funday to Sunday = 110%").problem).toMatch(/Line 1/);
  });

  // Consolidation (Dec 3, 2026): customer-type prices are Main proof 3's rate rules ("Item: type School = 90%",
  // rateRulesOn), read by the same one price step; the customer price list keeps phones only.
  it("customer-type prices; a customer's own price wins over the type's", () => {
    const list = "(845) 555-0199: Castle Bounce House = $120";
    expect(parseCustomerPrices(list).problem).toBeNull();
    expect(parseCustomerPrices("Type School: Castle Bounce House = 90%").problem).toMatch(/Line 1/); // one way to write it: a rate rule
    const s = { customerPriceListsOn: true, customerPriceList: list, rateRulesOn: true, rateRules: "Castle Bounce House: type School = 90%" };
    expect(lineRuleTargets([line], { eventDate: "2027-09-07", phone: "+18455550100", customerType: "School" }, s, () => null).get(1)?.cents).toBe(9000);
    expect(lineRuleTargets([line], { eventDate: "2027-09-07", phone: "+18455550199", customerType: "School" }, s, () => null).get(1)?.cents).toBe(12000);
    expect(lineRuleTargets([line], { eventDate: "2027-09-07", phone: "+18455550100", customerType: "Family" }, s, () => null).size).toBe(0);
    expect(lineRuleTargets([line], { eventDate: "2027-09-07", phone: "+18455550100", customerType: "School" }, { ...s, rateRulesOn: false }, () => null).size).toBe(0);
  });

  it("the live total and the saved order both read the customer's type", () => {
    const src = readFileSync("src/lib/rule-types/line-prices.ts", "utf8");
    expect(src).toMatch(/cu\.customer_type/);
    expect(src).toMatch(/customerType: f0\?\.ctype/);
    expect(readFileSync("src/lib/rule-types/rate-rules.ts", "utf8")).toMatch(/schema\.customers\.customerType/);
  });
});

describe("CR-B25 / CR-B26 / CR-B27: customer, organization and venue profiles", () => {
  it("Off (the default): every save is refused and nothing is written", async () => {
    await expect(rp.saveCustomerExtras(cust, { tags: "VIP" }, leah, D)).rejects.toThrow(/turned off/);
    await expect(rp.saveOrgBilling(cust, { poNumber: "1" }, leah, D)).rejects.toThrow(/turned off/);
    await expect(rp.saveVenueDetails(cust, 1, { surface: "Grass" }, leah, D)).rejects.toThrow(/turned off/);
    expect(await db.select().from(schema.recordProfiles)).toEqual([]);
  });

  it("CR-B25 On: tags, referral source, blocked with a reason, billing address; logged", async () => {
    const s = { customerProfileExtrasOn: true, referralSourceList: "Google\nFriend or Family" };
    await expect(rp.saveCustomerExtras(cust, { referralSource: "Radio" }, leah, s)).rejects.toThrow(/from the list/);
    await expect(rp.saveCustomerExtras(cust, { blocked: "on" }, leah, s)).rejects.toThrow(/reason/);
    const x = await rp.saveCustomerExtras(cust, { tags: "VIP, Camp, vip", referralSource: "google", blocked: "on", blockedReason: "Unpaid balance", billingAddress: "1 Main St, Monroe, NY 10950" }, leah, s);
    expect(x).toMatchObject({ tags: ["VIP", "Camp"], referralSource: "google", blocked: true, blockedReason: "Unpaid balance", blockedBy: leah, billingAddress: "1 Main St, Monroe, NY 10950" });
    expect(x.blockedAt).toBeTruthy();
    const un = await rp.saveCustomerExtras(cust, { tags: "VIP" }, sara, s);
    expect(un).toMatchObject({ blocked: false, blockedReason: "", blockedAt: null });
    const log = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "customer.profile_saved"), eq(schema.auditLog.entityId, String(cust))));
    expect(log.length).toBe(2);
    expect(() => rp.parseTags(Array.from({ length: 11 }, (_, i) => `t${i}`).join(","))).toThrow(/At most 10/);
  });

  it("CR-B26 On: purchase order details and consolidated billing (one level, never itself)", async () => {
    const s = { orgBillingDetailsOn: true };
    await expect(rp.saveOrgBilling(cust, { billToCustomerId: String(cust) }, leah, s)).rejects.toThrow(/itself/);
    await expect(rp.saveOrgBilling(cust, { billToCustomerId: "999999" }, leah, s)).rejects.toThrow(/not found/);
    const b = await rp.saveOrgBilling(cust, { poRequired: "on", poNumber: "PO-2027-14", poNotes: "Send to the office", billToCustomerId: `#${district}` }, leah, s);
    expect(b).toEqual({ poRequired: true, poNumber: "PO-2027-14", poNotes: "Send to the office", billToCustomerId: district });
    expect(await rp.billedFor(district)).toEqual([{ id: cust, name: "Monroe School" }]);
    await expect(rp.saveOrgBilling(district, { billToCustomerId: String(cust) }, leah, s)).rejects.toThrow(/another customer/);
    // the earlier CR-B25 fields are kept
    expect((await rp.customerExtras(cust)).tags).toEqual(["VIP"]);
  });

  it("CR-B27 On: a saved venue's access, map pin, permit, surface and power; only the customer's own venue", async () => {
    const s = { venueDetailsOn: true };
    const [v] = await db.insert(schema.customerContacts).values({ customerId: cust, kind: "address", value: "2 Field Rd, Monroe, NY 10950", label: "Sports Field" }).returning();
    const [other] = await db.insert(schema.customerContacts).values({ customerId: district, kind: "address", value: "9 Office Rd, Goshen, NY 10924" }).returning();
    await expect(rp.saveVenueDetails(cust, other.id, { surface: "Grass" }, leah, s)).rejects.toThrow(/not one of this customer/);
    await expect(rp.saveVenueDetails(cust, v.id, { mapPin: "here" }, leah, s)).rejects.toThrow(/latitude, longitude/);
    const d = await rp.saveVenueDetails(cust, v.id, { accessInstructions: "Gate code at the office", mapPin: "41.3412, -74.1682", permitRequired: "on", permitNotes: "Town park permit", surface: "Grass", power: "Outlet 80 feet away" }, leah, s);
    expect(d).toEqual({ accessInstructions: "Gate code at the office", mapPin: "41.3412, -74.1682", permitRequired: true, permitNotes: "Town park permit", surface: "Grass", power: "Outlet 80 feet away" });
  });

  it("the customer page shows the Profile box only for the parts switched on; staff actions only", () => {
    const page = readFileSync("src/app/admin/(app)/customers/[id]/page.tsx", "utf8");
    expect(page).toMatch(/rp\.customerProfileExtrasOn\(ccSettings\) \|\| rp\.orgBillingDetailsOn\(ccSettings\) \|\| rp\.venueDetailsOn\(ccSettings\)/);
    const act = readFileSync("src/app/admin/(app)/customers/[id]/profile-actions.ts", "utf8");
    expect(act).toMatch(/requireStaff\(\["owner", "secretary"\]\)/);
  });
});

describe("CR-B31: each order line keeps its tax category, rate, taxable amount and overrides (lineTaxSnapshotOn)", () => {
  it("Off: nothing kept; On: every line, with a non-taxable category left out of the taxable amount", async () => {
    const r = await reserveItem({ orderId: null, productId: slide, qty: 1, eventDate: "2027-09-13", channel: "POS", status: "HOLD", holdExpiresAt: new Date(Date.now() + 600_000) });
    if (!r.ok) throw new Error("not booked");
    expect(await lineTaxSnapshot(db as never, r.orderId)).toBeNull();
    await saveSetting("lineTaxSnapshotOn" as never, true as never);
    await db.update(schema.orders).set({ taxPercent: "8.125" }).where(eq(schema.orders.id, r.orderId));
    const { refreshOrderTotals } = await import("@/lib/services/pricing");
    await refreshOrderTotals(r.orderId);
    const snap = await lineTaxSnapshot(db as never, r.orderId);
    const line = Object.values(snap!.lines)[0];
    expect(line).toMatchObject({ productId: slide, qty: 1, unitCents: 15000, taxed: true, ratePercent: "8.125", taxableCents: 15000 });
    expect(snap!.taxExempt).toBe(false);
    // a non-taxable category while tax categories are on
    await saveSetting("taxCategoriesOn" as never, true as never);
    await db.update(schema.products).set({ details: { _taxCategory: "Non-Taxable" } }).where(eq(schema.products.id, slide));
    await refreshOrderTotals(r.orderId);
    const l2 = Object.values((await lineTaxSnapshot(db as never, r.orderId))!.lines)[0];
    expect(l2).toMatchObject({ category: "Non-Taxable", taxed: false, taxableCents: 0 });
    await saveSetting("taxCategoriesOn" as never, false as never);
    await db.update(schema.products).set({ details: {} }).where(eq(schema.products.id, slide));
    await saveSetting("lineTaxSnapshotOn" as never, false as never);
  });
});

// Consolidation (Dec 3, 2026): WF-119 is served by Main proof 3's packingListPartsOn (accessories and package
// contents, one switch); Main proof 1's packingListAccessoriesOn was the same feature and was removed.
describe("WF-119: required accessories in the pick and pack list (packingListPartsOn) and in availability (WF-16)", () => {
  it("Off: today's list; On with needs: each house adds its blower", async () => {
    const pl = await import("@/lib/packing-list");
    expect(D.packingListPartsOn).toBe(false);
    expect("packingListAccessoriesOn" in D).toBe(false);
    const blower = (await db.insert(schema.products).values({ categoryId: (await db.select().from(schema.categories).limit(1))[0].id, name: "Blower", priceCents: 0, quantity: 10, active: true }).returning())[0].id;
    await saveSetting("accessoryNeeds" as never, JSON.stringify({ [castle]: [{ accessoryProductId: blower, qtyPerUnit: 1 }] }) as never);
    const stops = [{ o: { id: 1 }, stop: "delivery" as const }, { o: { id: 2 }, stop: "delivery" as const }];
    const items = [{ orderId: 1, qty: 2, name: "Castle", productId: castle }, { orderId: 2, qty: 1, name: "Castle", productId: castle }, { orderId: 2, qty: 1, name: "Blower", productId: blower }];
    expect(pl.packingTotals(stops, await pl.withHiddenParts(items)).out).toEqual([{ name: "Blower", qty: 1 }, { name: "Castle", qty: 3 }]);
    await saveSetting("packingListPartsOn" as never, true as never);
    expect(pl.packingTotals(stops, await pl.withHiddenParts(items)).out).toEqual([{ name: "Blower", qty: 1 }, { name: "Blower (with Castle)", qty: 3 }, { name: "Castle", qty: 3 }]);
    await saveSetting("packingListPartsOn" as never, false as never);
    await saveSetting("accessoryNeeds" as never, "" as never);
    const page = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(page).toContain("pl.packingTotals(stops, [...(await pl.withHiddenParts(items)), ...pullExtras])");
  });
});

describe("WF-224: one written list of exclusions and deferred features; every outside account listed", () => {
  it("docs/exclusions-and-deferred.md is written from the register and is up to date", async () => {
    const fr = await import("@/lib/feature-register");
    expect(readFileSync(fr.EXCLUSIONS_DOC, "utf8"), "run npx tsx scripts/feature-register.ts").toBe(fr.exclusionsMarkdown());
    const rows = fr.registerRows();
    const doc = readFileSync(fr.EXCLUSIONS_DOC, "utf8");
    for (const r of rows.filter((x) => (fr.EXCLUDED_STATUSES as readonly string[]).includes(x.status))) expect(doc).toContain(`| ${r.id} | ${r.section} |`);
    for (const m of fr.MAIN_PLAN_EXCLUSIONS) expect(doc).toContain(`| ${m.id} | ${m.kind} |`);
    expect(doc).toContain("docs/handover/services-and-costs.md");
    expect(readFileSync("docs/handover/services-and-costs.md", "utf8")).toMatch(/\| Vercel \|[\s\S]*\| Neon \|/);
  });
});

describe("WF-216: milestones 0 to 8 with owner acceptance", () => {
  it("all nine, in order, each with its files (which exist) and an acceptance column nobody has filled for Abraham", () => {
    const doc = readFileSync("docs/milestones.md", "utf8");
    const rows = doc.split("\n").filter((l) => /^\| M\d \|/.test(l));
    expect(rows.map((r) => r.slice(2, 4))).toEqual(["M0", "M1", "M2", "M3", "M4", "M5", "M6", "M7", "M8"]);
    for (const r of rows) {
      for (const f of r.matchAll(/`([^`]+\.md)`/g)) expect(existsSync(f[1]), f[1]).toBe(true);
      expect(r.trim().endsWith("| Not yet |"), r).toBe(true);
    }
  });
});
