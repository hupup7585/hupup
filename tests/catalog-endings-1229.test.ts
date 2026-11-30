import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Abraham, Nov 30, 2026, 12:29 AM ET (approved phone wording, final): the catalog endings of key 8, built from pieces.
 * EMAILED: piece 1 catalog_emailed; TEXTED: piece 1 catalog_texted (no "in two separate messages"); then for both the
 * same three shared pieces in order: catalog_back_to_menu "To go back to the main menu, press star." / "Thank you for
 * calling Hup Up Attractions!" / goodbye_bye_for_now "Bye for now!". Star goes back to the main menu. Until Hark uploads
 * the new pieces the computer voice says them (and they are listed in the recording alert).
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAcat1229", fromNumber: "+18455550129", orderId: null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_sid: string, patch: { data?: Record<string, unknown> } & Record<string, unknown>) => {
    const { data, ...rest } = patch;
    Object.assign(h.session, rest);
    if (data) h.session.data = { ...h.session.data, ...data };
  },
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));
vi.mock("@/lib/catalog-send", async (orig) => ({ ...(await orig<typeof import("@/lib/catalog-send")>()), sendCatalogEmail: async () => ({ sent: true }), sendCatalogMessages: async () => ({ sent: true }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { BYE_FULL_RECORDINGS, MENU_COMBOS, PROMPTS, RETIRED_PROMPTS } from "@/lib/ivr/prompts";

const FROM = "+18455550129";
const call = (action: string, body: Record<string, string> = {}, query = "") => handleVoice({ action, query: new URLSearchParams(query), body: { CallSid: "CAcat1229", ...body }, callSid: "CAcat1229", from: FROM });
const plain = (x: string) => x.replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => plain(m[1]));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace("https://hupup.example/api/voice/", "").replace(/&amp;/g, "&");

const EMAILED = "We have just emailed you our catalog! Please check your inbox to explore a wide variety of attractions and endless fun for your entire family. If you do not see it, kindly check your spam or junk folder.";
const TEXTED = "We have just sent our catalog to your phone by text message! Please take a look to explore a wide variety of attractions and endless fun for your entire family.";
const SHARED = ["To go back to the main menu, press star.", "Thank you for calling Hup Up Attractions!", "Bye for now!"];

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});
beforeEach(() => {
  h.session.data = {};
});

describe("12:29 AM ET: the key 8 catalog endings in pieces", () => {
  it("the approved words, the new shared slot, the old star line retired", () => {
    expect(PROMPTS.catalog_emailed.text).toBe(EMAILED);
    expect(PROMPTS.catalog_texted.text).toBe(TEXTED);
    expect(PROMPTS.catalog_back_to_menu.text).toBe(SHARED[0]);
    expect(PROMPTS.catalog_bye.text).toBe("Thank you for calling Hup Up Attractions! Bye for now!"); // its lead + the shared Bye for now!
    expect(RETIRED_PROMPTS.has("catalog_main_star")).toBe(true);
    expect(BYE_FULL_RECORDINGS).not.toContain("catalog_texted"); // the old whole recording no longer plays
    expect(MENU_COMBOS.catalog_emailed).toEqual(["catalog_emailed", "pause", "catalog_back_to_menu", "pause", "catalog_bye"]);
  });

  it("email path: the 4 pieces in order, waiting for star; star = the main menu", async () => {
    h.session.data = { catLocal: "yossi", catDomain: "example.com" };
    const xml = await call("catalog-send");
    expect(said(xml)).toEqual([EMAILED, ...SHARED]);
    expect(xml).toContain("/api/voice/catalog-done");
    expect(redirect(await call("catalog-done", { Digits: "*" }))).toBe("menu");
  });

  it("text path: the 4 pieces in order, waiting for star (before: piece 1 and hang up); star = the main menu", async () => {
    const xml = plain(await call("tx-which-choice", { Digits: "1" }, "p=cat"));
    expect(said(xml)).toEqual([TEXTED, ...SHARED]);
    expect(xml).toContain("/api/voice/catalog-done");
    expect(xml).toMatch(/<Hangup\/>/); // no key: the call ends after the goodbye
    expect(redirect(await call("catalog-done", { Digits: "*" }))).toBe("menu");
  });

  it("the new pieces are listed for Hark to record (piece 1 of each, the shared star line)", async () => {
    const { allSlots } = await import("@/lib/recording-slots");
    const keys = allSlots([], {}).map((s) => s.key);
    for (const k of ["catalog_emailed", "catalog_texted", "catalog_back_to_menu", "catalog_bye#lead", "goodbye_bye_for_now"]) expect(keys, k).toContain(k);
  });
});
