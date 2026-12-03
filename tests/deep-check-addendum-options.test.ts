import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check addenda 1-3 (Abraham, Dec 2, 2026, 10:45-10:50 PM ET): every setting can have rules for where and when
   another value applies (channel, category, item, customer, order, dates, weekdays, Shabbos and Yom Tov), each On or
   Off; who may change it (Owner only by default); every choice shown with a label and note. Defaults = today. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { applyOptionRules, parseOptionRules, ruleApplies, settingsFor, settingsForOrder, websiteSettings, type OptionRule } from "@/lib/setting-options";
import { buildRule, checkChangeRoles, checkRuleList, eligibleDefs, ruleEligible, type RuleInput } from "@/lib/setting-options-check";
import { delegable, keysFor, mayChange } from "@/lib/setting-change-roles";
import { choiceLines, valueHint } from "@/lib/setting-choices";
import { configDef, configDefs } from "@/lib/config-registry";
import { careRules, overdueUnitIds } from "@/lib/unit-care";

const D = SETTING_DEFAULTS as Record<string, unknown>;
const base: RuleInput = { key: "confirmUnpaidNeedsReason", value: "on", on: true, channels: [], categoryIds: [], productIds: [], customers: "", orders: "", from: "", to: "", weekdays: [], shabbos: "any", note: "" };
const rule = (r: Partial<OptionRule>): OptionRule => ({ id: Math.random().toString(36).slice(2), key: "confirmUnpaidNeedsReason", value: true, on: true, shabbos: "any", ...r });
const never = () => false;
let cat = 0, cat2 = 0, pid = 0, pid2 = 0, cust = 0, ord = 0, ord2 = 0, secretary = 0;

beforeAll(async () => {
  cat = (await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning())[0].id;
  cat2 = (await db.insert(schema.categories).values({ name: "Paddle Boats", ivrDigit: 2, sortOrder: 2, active: true }).returning())[0].id;
  pid = (await db.insert(schema.products).values({ categoryId: cat, name: "Castle Bouncer", priceCents: 12000, quantity: 2, active: true }).returning())[0].id;
  pid2 = (await db.insert(schema.products).values({ categoryId: cat2, name: "Swan Boat", priceCents: 9000, quantity: 2, active: true }).returning())[0].id;
  cust = (await db.insert(schema.customers).values({ name: "Test Family", phone: "+18455550101" }).returning())[0].id;
  ord = (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2026-12-20", pickupDate: "2026-12-21", customerId: cust, totalCents: 1, paidCents: 0 }).returning())[0].id;
  await db.insert(schema.orderItems).values({ orderId: ord, productId: pid, qty: 1, unitPriceCents: 100 });
  ord2 = (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2026-12-20", pickupDate: "2026-12-21", totalCents: 1, paidCents: 0 }).returning())[0].id;
  await db.insert(schema.orderItems).values({ orderId: ord2, productId: pid2, qty: 1, unitPriceCents: 100 });
  secretary = (await db.insert(schema.adminUsers).values({ name: "Office", phone: "+18455550102", role: "secretary" }).returning())[0].id;
});

describe("defaults stay today's", () => {
  it("no rules and Owner only, so every setting is exactly as saved", async () => {
    expect(D.optionRules).toBe("[]");
    expect(D.settingChangeRoles).toBe("{}");
    const st = (await getSettings()) as unknown as Record<string, unknown>;
    expect(applyOptionRules(st, { channel: "phone", orderId: ord })).toBe(st); // the very same object: nothing applied
    expect(st.confirmUnpaidNeedsReason).toBe(false);
  });
});

describe("where and when a rule applies", () => {
  const now = new Date("2026-12-08T17:00:00Z"); // Tuesday, noon in New York
  it("channel, category, item, customer and order: only where that is known and matches", () => {
    expect(ruleApplies(rule({ channels: ["phone"] }), { channel: "phone" }, now, never)).toBe(true);
    expect(ruleApplies(rule({ channels: ["phone"] }), { channel: "website" }, now, never)).toBe(false);
    expect(ruleApplies(rule({ channels: ["phone"] }), {}, now, never)).toBe(false);
    expect(ruleApplies(rule({ categoryIds: [cat] }), { categoryIds: [cat2, cat] }, now, never)).toBe(true);
    expect(ruleApplies(rule({ productIds: [pid] }), { productIds: [pid2] }, now, never)).toBe(false);
    expect(ruleApplies(rule({ customerIds: [cust] }), { customerId: cust }, now, never)).toBe(true);
    expect(ruleApplies(rule({ orderIds: [ord] }), { orderId: ord2 }, now, never)).toBe(false);
  });
  it("dates (New York time), weekdays, Shabbos and Yom Tov, and its own On or Off", () => {
    expect(ruleApplies(rule({ from: "2026-12-08", to: "2026-12-08" }), {}, now, never)).toBe(true);
    expect(ruleApplies(rule({ from: "2026-12-08T12:30" }), {}, now, never)).toBe(false);
    expect(ruleApplies(rule({ to: "2026-12-07" }), {}, now, never)).toBe(false);
    expect(ruleApplies(rule({ weekdays: [2] }), {}, now, never)).toBe(true);
    expect(ruleApplies(rule({ weekdays: [6] }), {}, now, never)).toBe(false);
    expect(ruleApplies(rule({ shabbos: "only" }), {}, now, never)).toBe(false);
    expect(ruleApplies(rule({ shabbos: "only" }), {}, now, () => true)).toBe(true);
    expect(ruleApplies(rule({ shabbos: "never" }), {}, now, () => true)).toBe(false);
    expect(ruleApplies(rule({ on: false }), {}, now, never)).toBe(false);
  });
  it("the lower rule wins; values keep the setting's type; the safety switches are never changed by a rule", () => {
    const st = { ...D, optionRules: JSON.stringify([rule({ key: "deliveryPhotoStops", value: "delivery" }), rule({ key: "deliveryPhotoStops", value: "pickup" }), rule({ key: "confirmUnpaidNeedsReason", value: "true" as never }), rule({ key: "liveRefundsOn", value: true }), rule({ key: "callRecording", value: true })]) };
    const out = applyOptionRules(st, {}, now) as Record<string, unknown>;
    expect(out.deliveryPhotoStops).toBe("pickup");
    expect(out.confirmUnpaidNeedsReason).toBe(true);
    expect(out.liveRefundsOn).toBe(D.liveRefundsOn);
    expect(out.callRecording).toBe(D.callRecording);
  });
  it("time-only rules apply everywhere (getSettings); rules for an order apply only to that order", async () => {
    await saveSetting("optionRules" as never, JSON.stringify([rule({ key: "deliveryPhotoStops", value: "delivery", from: "2020-01-01" }), rule({ key: "confirmUnpaidNeedsReason", value: true, orderIds: [ord] }), rule({ key: "closeAreasField", value: "hide", channels: ["website"] })]) as never);
    const st = (await getSettings()) as unknown as Record<string, unknown>;
    expect(st.deliveryPhotoStops).toBe("delivery");
    expect(st.confirmUnpaidNeedsReason).toBe(false);
    expect(((await settingsForOrder(ord)) as unknown as Record<string, unknown>).confirmUnpaidNeedsReason).toBe(true);
    expect(((await settingsForOrder(ord2)) as unknown as Record<string, unknown>).confirmUnpaidNeedsReason).toBe(false);
    expect(((await websiteSettings()) as unknown as Record<string, unknown>).closeAreasField).toBe("hide");
    expect(((await settingsFor({ channel: "admin" })) as unknown as Record<string, unknown>).closeAreasField).toBe("show");
    await saveSetting("optionRules" as never, "[]" as never);
  });
  it("a care booking block for one category only", async () => {
    const st = { ...D, careRemindersOn: true, careInspectEveryDays: "1", optionRules: JSON.stringify([rule({ key: "careBlockOverdue", value: true, categoryIds: [cat2] })]) };
    const u1 = (await db.insert(schema.equipmentUnits).values({ productId: pid, code: "C-1", createdAt: new Date(Date.now() - 9 * 86400000) }).returning())[0].id;
    const u2 = (await db.insert(schema.equipmentUnits).values({ productId: pid2, code: "S-1", createdAt: new Date(Date.now() - 9 * 86400000) }).returning())[0].id;
    const skip = await overdueUnitIds(careRules(st), st);
    expect(skip.has(u2)).toBe(true);
    expect(skip.has(u1)).toBe(false);
  });
});

describe("making a rule on the options screen", () => {
  it("checks the value like All Settings, refuses words and the money-or-recording switches", () => {
    expect(buildRule(base).ok).toBe(true);
    expect(buildRule({ ...base, key: "deliveryMarkDaysAhead", value: "5000" }).ok).toBe(false);
    expect(buildRule({ ...base, key: "paidConfirmedLine", value: "Thanks" }).ok).toBe(false);
    expect(buildRule({ ...base, key: "liveRefundsOn" }).ok).toBe(false);
    expect(buildRule({ ...base, from: "2026-12-10", to: "2026-12-09" }).ok).toBe(false);
    const r = buildRule({ ...base, orders: "11001, 1005", customers: "7", channels: ["phone", "bogus"], weekdays: ["5", "6"], shabbos: "never", from: "2026-12-10T18:00" });
    expect(r.ok && r.rule.orderIds).toEqual([10001, 5]);
    expect(r.ok && r.rule.channels).toEqual(["phone"]);
    expect(r.ok && r.rule.weekdays).toEqual([5, 6]);
    expect(r.ok && r.rule.value).toBe(true);
    expect(buildRule({ ...base, orders: "abc" }).ok).toBe(false);
  });
  it("switches and selectors from their own pages can have rules too (not the money-or-recording ones)", () => {
    const eligible = eligibleDefs().map((d) => d.key);
    expect(eligible).toContain("confirmUnpaidNeedsReason");
    expect(eligible).not.toContain("liveRefundsOn");
    expect(eligible).not.toContain("callRecording");
    expect(eligible.some((k) => configDef(k)?.mode === "page")).toBe(true);
    expect(checkRuleList(JSON.stringify([{ id: "x", key: "paidConfirmedLine", value: "Hi", on: true }]))).toMatch(/cannot have rules/);
    expect(parseOptionRules("not json")).toEqual([]);
  });
});

describe("who may change it", () => {
  it("Owner only by default; a role the Owner ticks gets that setting on My Settings; money and words never", async () => {
    const me = { userId: secretary, role: "secretary" };
    expect(await keysFor({ userId: 1, role: "owner" }, D)).toBe("all");
    expect([...((await keysFor(me, D)) as Set<string>)]).toEqual([]);
    const st = { ...D, settingChangeRoles: JSON.stringify({ deliveryMarkDaysAhead: ["secretary"], autoFeesOn: ["secretary"] }) };
    expect(await mayChange(me, "deliveryMarkDaysAhead", st)).toBe(true);
    expect(await mayChange(me, "autoFeesOn", st)).toBe(false); // Payments: the Owner's alone
    expect(delegable(configDef("autoFeesOn"))).toBe(false);
    expect(checkChangeRoles(JSON.stringify({ autoFeesOn: ["secretary"] }))).toMatch(/Owner's alone/);
    expect(checkChangeRoles(JSON.stringify({ deliveryMarkDaysAhead: ["secretary", "role:4"] }))).toBeNull();
  });
});

describe("every choice shows (addenda 2 and 3)", () => {
  it("every switch and selector has a label and a one-line note for each choice; value fields say what they take", () => {
    for (const d of configDefs()) {
      if (d.type === "bool" || d.type === "choice") {
        const lines = choiceLines(d);
        expect(lines.length, d.key).toBeGreaterThanOrEqual(2);
        for (const l of lines) expect(l.label && l.note, `${d.key} ${l.value}`).toBeTruthy();
      } else if (["int", "number", "text", "list"].includes(d.type)) expect(valueHint(d), d.key).toBeTruthy();
    }
    expect(choiceLines(configDef("deliveryPhotoStops")!).map((l) => l.value)).toEqual(["both", "delivery", "pickup"]);
    expect(ruleEligible(configDef("deliveryPhotoStops"))).toBe(true);
  });
  it("the options screen shows choices, now and default, the value, rules and who may change it", () => {
    const page = readFileSync("src/app/admin/(app)/config/options/page.tsx", "utf8");
    for (const mark of ["data-option-choice", "data-option-on-now", "data-option-is-default", "data-option-set-value", "data-option-add-rule", "data-option-who", "data-owner-only-note", 'name="channels"', 'name="categoryIds"', 'name="productIds"', 'name="customers"', 'name="orders"', 'name="from"', 'name="to"', 'name="weekdays"', 'name="shabbos"']) expect(page, mark).toContain(mark);
  });
  it("the phone line and the website read their own channel's rules", () => {
    expect(readFileSync("src/lib/ivr/flow.ts", "utf8")).toMatch(/applyOptionRules\([^)]*channel: "phone"/);
    for (const p of ["src/app/page.tsx", "src/app/pay/[orderId]/page.tsx", "src/app/p/[slug]/page.tsx", "src/app/account/page.tsx", "src/app/paid/page.tsx"]) expect(readFileSync(p, "utf8"), p).toMatch(/websiteSettings/);
  });
});
