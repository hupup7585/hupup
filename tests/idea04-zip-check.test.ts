import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Phone idea #4, delivery area by phone (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off): after the key 7
 * hours, key 1 checks a ZIP code: whether we deliver and the charge from Delivery settings. Simulated calls.
 */
const h = vi.hoisted(() => ({ waiting: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => {
  const real = await orig<typeof import("@/lib/ivr/prompts")>();
  const { ZIP_CHECK_LINES } = await import("@/lib/ivr/zip-check");
  return { ...real, loadPromptOverrides: async () => Object.fromEntries(ZIP_CHECK_LINES.filter((k) => !h.waiting.includes(k)).map((k) => [k, { text: null, audioUrl: null, approvedAt: new Date() }])) };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { clearSettingsCache, getSettings, saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { dollarWords, ZIP_CHECK_LINES, zipAnswerLine, zipCheck } from "@/lib/ivr/zip-check";
import { zoneFee } from "@/lib/delivery-areas";

const SID = "CAidea04";
const call = (action: string, digits?: string, query = new URLSearchParams()) =>
  handleVoice({ action, query, body: { CallSid: SID, ...(digits !== undefined ? { Digits: digits } : {}) }, callSid: SID, from: "+18455550404" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&")).join(" ");
const set = async (k: string, v: string) => {
  await saveSetting(k as never, v as never, null);
  clearSettingsCache?.();
};
let s: Record<string, unknown>;
const NOW = new Date("2026-06-15T16:00:00Z"); // outside any free delivery promo dates

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  s = { ...((await getSettings()) as Record<string, unknown>), deliveryPromoOn: false };
  await call("incoming");
});

describe("idea #4: ZIP code check", () => {
  it("is off; charge said; 10950 shared with Kiryas Joel; every line a draft with no contractions", () => {
    expect(SETTING_DEFAULTS.phoneZipCheck).toBe("off");
    expect(SETTING_DEFAULTS.phoneZipCheckFee).toBe("say");
    expect(SETTING_DEFAULTS.phoneZipCheckKjZips).toBe("10950");
    for (const k of ZIP_CHECK_LINES) {
      expect((PROMPTS[k] as { pending?: boolean }).pending).toBe(true);
      expect(PROMPTS[k].text).not.toMatch(/\b\w+'(t|s|re|ll|ve|d)\b/i);
      expect(PROMPTS[k].text).not.toMatch(/oops/i);
    }
  });

  it("answers: not five digits; outside Orange County; a nearby town; the rest of the county; the shared Kiryas Joel ZIP", async () => {
    expect(await zipCheck("1095", s, NOW)).toEqual({ kind: "invalid" });
    expect(await zipCheck("10001", s, NOW)).toEqual({ kind: "no", zip: "10001" });
    expect(await zipCheck("10918", s, NOW)).toMatchObject({ kind: "yes", town: "Chester", feeCents: zoneFee("area", s as never, NOW) });
    expect(await zipCheck("12771", s, NOW)).toMatchObject({ kind: "yes", town: "Port Jervis", feeCents: zoneFee("outside", s as never, NOW) });
    expect(await zipCheck("10950", s, NOW)).toMatchObject({ kind: "shared", town: "Monroe", kjCents: zoneFee("local", s as never, NOW), areaCents: zoneFee("area", s as never, NOW) });
  });

  it("the Owner's ZIP rules win when on (and Rules Only says no to any other ZIP)", async () => {
    const r = { ...s, deliveryRulesOn: true, deliveryRules: "ZIP 10918: $12.50" };
    const a = await zipCheck("10918", r, NOW);
    expect(a).toMatchObject({ kind: "yes", town: "Chester", feeCents: 1250 });
    expect(zipAnswerLine(a, r)[1].fee).toBe("12 dollars and 50 cents");
    expect(await zipCheck("12771", { ...r, deliveryRulesOnly: true }, NOW)).toEqual({ kind: "no", zip: "12771" });
  });

  it("lines: the charge, free, only yes, and the shared ZIP with both charges", () => {
    expect(zipAnswerLine({ kind: "yes", zip: "10918", town: "Chester", feeCents: 1500 }, s)).toEqual(["zipchk_yes_fee", { town: "Chester", fee: "15 dollars" }]);
    expect(zipAnswerLine({ kind: "yes", zip: "10918", town: "Chester", feeCents: 0 }, s)[0]).toBe("zipchk_free");
    expect(zipAnswerLine({ kind: "yes", zip: "10918", town: "Chester", feeCents: 1500 }, { ...s, phoneZipCheckFee: "none" })).toEqual(["zipchk_yes", { town: "Chester" }]);
    expect(zipAnswerLine({ kind: "shared", zip: "10950", town: "Monroe", kjCents: 1000, areaCents: 1500 }, s)).toEqual(["zipchk_kj_shared", { zip: "1 0 9 5 0", town: "Monroe", kj: "10 dollars", area: "15 dollars" }]);
    expect(zipAnswerLine({ kind: "no", zip: "10001" }, s)).toEqual(["zipchk_no", { zip: "1 0 0 0 1" }]);
    expect(dollarWords(100)).toBe("1 dollar");
  });

  it("simulated call, off: key 7 ends in the main menu with no offer (today)", async () => {
    await set("phoneZipCheck", "off");
    const xml = await call("hours");
    expect(xml).not.toContain("zip-check-key");
    expect(xml).toMatch(/\/api\/voice\/menu<\/Redirect>/);
  });

  it("simulated call, on but a line waiting: no offer", async () => {
    h.waiting = ["zipchk_no"];
    await set("phoneZipCheck", "key7");
    expect(await call("hours")).not.toContain("zip-check-key");
    h.waiting = [];
  });

  it("simulated call, on: offer, key 1, ZIP typed, answer, then the main menu", async () => {
    await set("phoneZipCheck", "key7");
    const xml = await call("hours");
    expect(xml).toContain("zip-check-key");
    expect(said(xml)).toContain(PROMPTS.zipchk_offer.text);
    expect(await call("zip-check-key", "1")).toMatch(/\/api\/voice\/zip-check<\/Redirect>/);
    expect(await call("zip-check-key", "")).toMatch(/\/api\/voice\/menu<\/Redirect>/);
    expect(said(await call("zip-check"))).toContain(PROMPTS.zipchk_enter.text);
    const got = await call("zip-check-got", "10918");
    expect(said(got)).toMatch(/^Yes, we deliver to Chester/);
    expect(got).toMatch(/\/api\/voice\/menu<\/Redirect>/);
    const bad = await call("zip-check-got", "12");
    expect(said(bad)).toContain(PROMPTS.zipchk_invalid.text);
    expect(bad).toMatch(/zip-check\?n=1<\/Redirect>/);
    const bad2 = await call("zip-check-got", "12", new URLSearchParams({ n: "1" }));
    expect(bad2).toMatch(/\/api\/voice\/menu<\/Redirect>/);
    expect(said(await call("zip-check-got", "10001"))).toContain("We do not deliver to zip code 1 0 0 0 1.");
    await set("phoneZipCheck", "off");
  });
});
