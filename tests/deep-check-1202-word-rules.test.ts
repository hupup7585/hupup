import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026, items 14-16 (Abraham's word rules on the phone):
   14: no spoken line says "Shabbos" (spoken is "Shabbes"); the card cut-off draft names the day ({reason}).
   15: the price in every add offer: priced drafts behind Admin addOfferSaysPrice (off = today), played only once approved.
   16: the Terms line says "#" (read "hash"): a draft saying "pound" replaces it once approved. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAwr1", fromNumber: "+18455550188", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  prompts: {} as Record<string, { approvedAt?: Date; text?: string | null }>,
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({ ...h.prompts }) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";

type Def = { text: string; message?: boolean; pending?: boolean; vars?: string[] };
const ALL = PROMPTS as unknown as Record<string, Def>;
const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAwr1", ...body }, callSid: "CAwr1", from: "+18455550188" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const approve = (...keys: string[]) => keys.forEach((k) => (h.prompts[k] = { approvedAt: new Date(), text: null }));
const DAY = "2026-12-22";
let day = 10;
const second = async () => {
  const d = `2026-12-${day++}`; // a fresh day each time: one paddle boat in the cart, others still free
  await call("add", {}, `p=${boat}&d=${d}&q=1`);
  return call("added-second", {}, `p=${boat}&d=${d}`);
};
let boat = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  const [c] = await db.insert(schema.categories).values({ name: "Paddle Boats", spokenName: "Paddle Boats", ivrDigit: 3, sortOrder: 3, active: true }).returning();
  boat = (await db.insert(schema.products).values({ categoryId: c.id, name: "paddle boat", priceCents: 7500, quantity: 3, active: true, sortOrder: 1 }).returning())[0].id;
  const [b] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  await db.insert(schema.products).values({ categoryId: b.id, name: "Soft Hop", priceCents: 10000, quantity: 5, active: true });
});
beforeEach(() => {
  h.session.orderId = null;
  h.session.data = {};
  h.prompts = {};
});

describe("item 14: Shabbes, never Shabbos, in a spoken line", () => {
  it("no spoken line says Shabbos, Shabbat or Sabbath", () => {
    const bad = Object.entries(ALL).filter(([, d]) => !d.message && /Shabbos|Shabbat|Sabbath/i.test(d.text)).map(([k]) => k);
    expect(bad).toEqual([]);
  });
  it("the card cut-off draft names the day, and stays a draft", () => {
    expect(ALL.card_cutoff_soon.text).toContain("{reason}");
    expect(ALL.card_cutoff_soon.pending).toBe(true);
  });
});

describe("item 15: the price in add offers", () => {
  it("every add offer says a price, or has a priced draft", () => {
    const offers = Object.entries(ALL).filter(([k, d]) => !d.message && !d.pending && /^To add (another|a second one|ocean balls), press \d\.$/.test(d.text) && !k.endsWith("_price"));
    expect(offers.length).toBeGreaterThan(3);
    // laser_second_set is no longer played (Decision 96: the key 9 lines with the price replaced it)
    const missing = offers.filter(([k]) => !(`${k}_price` in ALL) && k !== "laser_second_set").map(([k]) => k);
    expect(missing).toEqual([]);
    for (const k of ["second_laser_price", "second_paddle_price", "ocean_offer_price", "cart_ocean_price"]) {
      expect(ALL[k].text, k).toContain("{price}");
      expect(ALL[k].pending, k).toBe(true);
    }
  });
  it("default off: today's line, even when approved", async () => {
    expect((SETTING_DEFAULTS as unknown as Record<string, unknown>).addOfferSaysPrice).toBe(false);
    approve("second_paddle_price");
    expect(said(await second())).toContain("To add a second one, press 1.");
  });
  it("on but the words not approved: still today's line", async () => {
    await saveSetting("addOfferSaysPrice", true);
    expect(said(await second())).toContain("To add a second one, press 1.");
  });
  it("on and approved: the priced line, with the item's price", async () => {
    await saveSetting("addOfferSaysPrice", true);
    approve("second_paddle_price", "ocean_offer_price");
    const xml = said(await second());
    expect(xml).toContain("To add a second one for 75 dollars, press 1.");
    const ocean = said(await call("resume-added", {}, `d=${DAY}&o=${DAY}`));
    expect(ocean.some((s) => /^To add ocean balls, starting at \d+ dollars, press 9\.$/.test(s))).toBe(true);
    await saveSetting("addOfferSaysPrice", false);
  });
});

describe("item 16: pound, not #", () => {
  it("only the Terms line says #, and its pound draft does not", () => {
    const hash = Object.entries(ALL).filter(([, d]) => !d.message && d.text.includes("#")).map(([k]) => k);
    expect(hash).toEqual(["terms_notice"]);
    expect(ALL.terms_notice_pound.text).not.toContain("#");
    expect(ALL.terms_notice_pound.text).toMatch(/^By pressing pound, .*To continue, press pound\.$/);
    expect(ALL.terms_notice_pound.pending).toBe(true);
  });
  it("the Terms step plays # until the pound draft is approved, then pound", async () => {
    expect(said(await call("terms")).join(" ")).toContain("By pressing #");
    approve("terms_notice_pound");
    expect(said(await call("terms")).join(" ")).toContain("By pressing pound");
  });
});
