import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Deep audit, new plan 9C item 24 (Abraham, Dec 2, 2026): the order of the item taken choices (Offers During the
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
import { TAKEN_DATES_FIRST_WORDS, phoneOffers, takenKeys } from "@/lib/phone-offers";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA925", ...body }, callSid: "CA925", from: "+18455550925" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const Q = "p=5&d=2027-01-10";

beforeEach(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  h.prompts = {};
});

describe("item taken: the order of the two choices", () => {
  it("default: 1 closest sizes, 2 nearest days", async () => {
    expect(redirect(await call("taken-choice", { Digits: "1" }, Q))).toBe(`taken-size?${Q}`);
    expect(redirect(await call("taken-choice", { Digits: "2" }, Q))).toBe(`nearest-date?${Q}`);
  });
  it("nearest days first chosen: today's keys stay while the line still says sizes first", async () => {
    await saveSetting("phoneOfferTakenOrder", "dates");
    expect(redirect(await call("taken-choice", { Digits: "1" }, Q))).toBe(`taken-size?${Q}`);
  });
  it("once the line's words say nearest days first, the keys swap", async () => {
    h.prompts = { item_not_available: { text: TAKEN_DATES_FIRST_WORDS } };
    expect(redirect(await call("taken-choice", { Digits: "1" }, Q))).toBe(`nearest-date?${Q}`);
    expect(redirect(await call("taken-choice", { Digits: "2" }, Q))).toBe(`taken-size?${Q}`);
    // sizes first chosen again: back to today's even with those words
    await saveSetting("phoneOfferTakenOrder", "sizes");
    expect(redirect(await call("taken-choice", { Digits: "1" }, Q))).toBe(`taken-size?${Q}`);
  });
  it("the words check", () => {
    const o = phoneOffers({ phoneOfferTakenOrder: "dates" });
    expect(takenKeys(o, TAKEN_DATES_FIRST_WORDS).live).toBe(true);
    expect(takenKeys(o, "To hear the closest sizes, press 1. To hear the nearest days for this item, press 2.").live).toBe(false);
    expect(takenKeys(o, null).dates).toBe("2");
  });
});
