import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * PH-17 (Dec 2, 2026): item taken, sizes first or nearest days first, per category, and days only. Default today.
 * Call). Default: 1 closest sizes, 2 nearest days (today). Nearest days first is used only once the item taken line's
 * words say that order. Simulated calls on an in-memory database.
 */
const h = vi.hoisted(() => ({ prompts: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.prompts }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { saveSetting } from "@/lib/settings";
import { db, schema } from "@/lib/db";
import { configDef, validateConfig } from "@/lib/config-registry";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA917", ...body }, callSid: "CA917", from: "+18455550917" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
const ok = (at: string) => ({ approvedAt: new Date(), text: at });
const DATES = "Sorry, that item is not available on that day. To hear the nearest days for this item, press 1. To hear the closest sizes, press 2.";
const ONLY = "Sorry, that item is not available on that day. To hear the nearest days for this item, press 1.";
let balloon = 0, laser = 0, boat = 0, cBalloon = 0, cLaser = 0;
const D = "2027-01-10";

beforeEach(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  // the item taken menu as it was before v2 (Admin "itemTakenMenuV2" Off; v2 is in tests/item-taken-menu-v2.test.ts)
  await set("itemTakenMenuV2", false);
  (await import("@/lib/settings")).clearSettingsCache();
  h.prompts = {};
  if (!balloon) {
    const cat = async (name: string, d: number) => (await db.insert(schema.categories).values({ name, ivrDigit: d, sortOrder: d, active: true }).returning())[0].id;
    cBalloon = await cat("Jumping Balloons", 1);
    cLaser = await cat("Laser Tag", 2);
    const cBoat = await cat("Paddle Boats", 3);
    const prod = async (c: number, name: string) => (await db.insert(schema.products).values({ categoryId: c, name, priceCents: 10000, quantity: 1, active: true }).returning())[0].id;
    balloon = await prod(cBalloon, "Castle Bouncer");
    await prod(cBalloon, "Mega Slide");
    laser = await prod(cLaser, "Laser Tag Arena");
    await prod(cLaser, "Laser Tag Pack 6");
    boat = await prod(cBoat, "Paddle Boat");
  }
  await set("phoneOfferTakenOrder", "sizes");
  await set("phoneOfferTakenPerCategory", "");
  await set("phoneOfferTakenDaysOnlySingle", false);
});
const q = (p: number) => `p=${p}&d=${D}`;

describe("PH-17: item taken order", () => {
  it("default: the approved line, 1 sizes, 2 days, for every item", async () => {
    for (const p of [balloon, laser, boat]) {
      expect(await call("booked", {}, q(p))).toContain("To hear the closest sizes, press 1.");
      expect(redirect(await call("taken-choice", { Digits: "1" }, q(p)))).toBe(`taken-size?${q(p)}`);
      expect(redirect(await call("taken-choice", { Digits: "2" }, q(p)))).toBe(`nearest-date?${q(p)}`);
    }
  });
  it("per category: laser days first, balloons sizes first, once its line is approved", async () => {
    await set("phoneOfferTakenPerCategory", JSON.stringify({ [cLaser]: "dates", [cBalloon]: "sizes" }));
    expect(redirect(await call("taken-choice", { Digits: "1" }, q(laser)))).toBe(`taken-size?${q(laser)}`); // still waiting
    h.prompts = { item_not_available_dates_first: ok(DATES) };
    expect(await call("booked", {}, q(laser))).toContain(DATES);
    expect(redirect(await call("taken-choice", { Digits: "1" }, q(laser)))).toBe(`nearest-date?${q(laser)}`);
    expect(redirect(await call("taken-choice", { Digits: "2" }, q(laser)))).toBe(`taken-size?${q(laser)}`);
    expect(redirect(await call("taken-choice", { Digits: "1" }, q(balloon)))).toBe(`taken-size?${q(balloon)}`);
  });
  it("days only: a category, or an item with no other size; key 2 is then not a choice", async () => {
    h.prompts = { item_not_available_days_only: ok(ONLY) };
    expect(redirect(await call("taken-choice", { Digits: "1" }, q(boat)))).toBe(`taken-size?${q(boat)}`); // switch off: today
    await set("phoneOfferTakenDaysOnlySingle", true);
    expect(await call("booked", {}, q(boat))).toContain(ONLY);
    expect(redirect(await call("taken-choice", { Digits: "1" }, q(boat)))).toBe(`nearest-date?${q(boat)}`);
    expect(redirect(await call("taken-choice", { Digits: "2" }, q(boat)))).toBe(`booked?${q(boat)}`);
    expect(redirect(await call("taken-choice", { Digits: "1" }, q(balloon)))).toBe(`taken-size?${q(balloon)}`); // has other sizes
    await set("phoneOfferTakenPerCategory", JSON.stringify({ [cBalloon]: "days_only" }));
    expect(redirect(await call("taken-choice", { Digits: "1" }, q(balloon)))).toBe(`nearest-date?${q(balloon)}`);
  });
  it("days only waits for its line: today's menu until approved", async () => {
    await set("phoneOfferTakenDaysOnlySingle", true);
    expect(await call("booked", {}, q(boat))).toContain("To hear the closest sizes, press 1.");
  });
  it("no free date within three months: the nearest days step still answers (no crash)", async () => {
    const c = (await db.insert(schema.categories).values({ name: "Canoes", ivrDigit: 4, sortOrder: 4, active: true }).returning())[0].id;
    const none = (await db.insert(schema.products).values({ categoryId: c, name: "Canoe", priceCents: 5000, quantity: 0, active: true }).returning())[0].id;
    const xml = await call("nearest-date", {}, q(none));
    expect(xml).toMatch(/<Response>.*<\/Response>/s);
    expect(xml).not.toContain("Application error");
  });
  it("Admin rule", () => {
    const r = (v: string) => { const x = validateConfig(configDef("phoneOfferTakenPerCategory")!, v); return x.ok ? null : x.error; };
    expect(r('{"3": "days_only"}')).toBeNull();
    expect(r('{"3": "maybe"}')).toMatch(/sizes, dates or days_only/);
    expect(r('{"x": "sizes"}')).toMatch(/not a category number/);
  });
});
