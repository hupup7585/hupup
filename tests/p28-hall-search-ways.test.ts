import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* PH-28 (Dec 2, 2026): lookup screen 1, key 4 "To find an address for a hall, press 4." Off today; say the name, a
   list, the first letters, or customer service, each only once its own words are approved. */
const h = vi.hoisted(() => ({ session: { callSid: "CAp28", fromNumber: "+18455550313", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" } }));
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
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => (globalThis as { __ov?: object }).__ov ?? {} }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";

const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAp28", ...body }, callSid: "CAp28", from: "+18455550313" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
import { multiTapLetter, hallsByLetters } from "@/lib/ivr/flow";

/* P28 (Abraham, Dec 3, 2026, 11:32 PM to 11:45 PM ET): the hall search ways after key 4. Every new line is a draft; the
   tests approve test copies of the drafts (preview only), never the app's words. */
const DRAFTS = ["hall_say", "hall_got", "hall_none", "hall_press", "hall_letter_one", "hall_letter_tap", "hall_letter_next", "hall_phone_enter", "hall_way_name", "hall_way_letters", "hall_way_list", "hall_way_phone"];
const approveAll = () => ((globalThis as { __ov?: object }).__ov = Object.fromEntries(DRAFTS.map((k) => [k, { text: (PROMPTS as Record<string, { text: string }>)[k].text, approvedAt: new Date() }])));
const drafts = () => ((globalThis as { __ov?: object }).__ov = {});
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
const ids: Record<string, number> = {};
const HALLS = ["Apiryon Hall", "Ateres Golda Hall", "Ateres Meisels and Ateres Paz Hall", "Bais Rochel Paradise", "Beer Sheva Hall", "Bnei Torah Hall", "Congregation Hall", "Klove Plaza Hall", "Kinor Duvid", "Sefiyer Hall", "Ateres Chaya", "Ateres Malka", "Ateres Rivka", "Ateres Shira", "Ateres Tova", "Ateres Yosef"];

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const rows = await db.insert(schema.directoryEntries).values(HALLS.map((n, i) => ({ lastName: n, firstName: "", house: String(10 + i), street: "Forest Rd", town: "Monroe", zip: "10950", ...(["Kinor Duvid", "Congregation Hall"].includes(n) ? { phone: "+18457835800" } : n === "Sefiyer Hall" ? { phone: "+18455550888" } : {}) }))).returning();
  for (const r of rows) ids[r.lastName] = r.id;
  await set("lookupHallKey", "off");
});
beforeEach(async () => {
  approveAll();
  h.session.data = {};
  await set("hallSearchWays", "name, letters, list, phone");
  await set("hallLetterMethod", "one_press");
});

describe("P28: hall search ways", () => {
  it("default: empty (today); every new line is a draft, so nothing changes on live", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).hallSearchWays).toBe("");
    for (const k of DRAFTS.filter((k) => k.startsWith("hall_way") || k.startsWith("hall_letter") || k === "hall_phone_enter")) expect((PROMPTS as Record<string, { pending?: boolean }>)[k].pending, k).toBe(true);
    drafts();
    await set("hallSearchWays", ""); // today: no hall ways (Abraham's approved hall words, Dec 4, stay behind this switch)
    expect(await call("addr-lookup")).not.toContain("hall, press 4");
    expect(await call("addr-lookup-choice", { Digits: "4" })).toContain("not a valid selection");
  });
  it("key 4 opens the ways, in the Admin order, one key each", async () => {
    expect(await call("addr-lookup")).toContain("To find an address for a hall, press 4.");
    expect(redirect(await call("addr-lookup-choice", { Digits: "4" }))).toBe("hall-ways");
    const w = said(await call("hall-ways"));
    expect(w).toContain("To say the name of the hall, press 1.");
    expect(w).toContain("To search by the first letter of the hall name, press 2.");
    expect(w).toContain("To hear the list of all halls, press 3.");
    expect(w).toContain("To search by the phone number of the hall, press 4.");
    expect(redirect(await call("hall-ways-choice", { Digits: "3" }))).toBe("hall-list");
    expect(redirect(await call("hall-ways-choice", { Digits: "*" }))).toBe("addr-lookup");
  });
  it("one way only: straight to it", async () => {
    await set("hallSearchWays", "list");
    expect(redirect(await call("hall-ways"))).toBe("hall-list");
  });
  it("list: every hall, alphabetical, two-digit keys; pick one = read back with press 1; wrong key; the list repeats", async () => {
    const xml = await call("hall-list");
    const w = said(xml);
    expect(w).toContain("For Apiryon Hall, press zero one.");
    expect(w).toContain("For Sefiyer Hall, press one six.");
    expect(w.indexOf("Apiryon")).toBeLessThan(w.indexOf("Bais Rochel"));
    expect(xml).toContain('numDigits="2"');
    expect(redirect(await call("hall-list-choice", { Digits: "99" }))).toBe("hall-list");
    expect(redirect(await call("hall-list-choice", { Digits: "" }))).toBe("hall-list");
    expect(redirect(await call("hall-list-choice", { Digits: "01" }))).toBe("hall-pick");
    const pick = said(await call("hall-pick"));
    expect(pick).toContain("You chose Apiryon Hall.");
    expect(pick).toContain("If this is correct, press 1. To choose another hall, press 2.");
    expect(redirect(await call("hall-pick-choice", { Digits: "1" }, "n=1"))).toBe("addr-check?dir=1");
    expect(h.session.data).toMatchObject({ house: "10", street: "Forest Rd", hallName: "Apiryon Hall" });
  });
  it("name: exact, close and unknown names", async () => {
    expect(await call("hall-name")).toContain('input="speech"');
    expect(redirect(await call("hall-heard", { SpeechResult: "Kinor Duvid" }))).toBe("hall-pick");
    expect(h.session.data.hallMatches).toEqual([ids["Kinor Duvid"]]);
    expect(redirect(await call("hall-heard", { SpeechResult: "klove plaza" }))).toBe("hall-pick");
    expect(h.session.data.hallMatches).toEqual([ids["Klove Plaza Hall"]]);
    const none = await call("hall-heard", { SpeechResult: "zzqx" });
    expect(said(none)).toContain("Sorry, we could not find that hall.");
  });
  it("phone: unique number = read back; a shared number lists its halls with one key each; unknown; star back", async () => {
    expect(redirect(await call("hall-phone-got", { Digits: "8455550888" }))).toBe("hall-pick");
    expect(h.session.data.hallMatches).toEqual([ids["Sefiyer Hall"]]);
    expect(redirect(await call("hall-phone-got", { Digits: "18457835800" }))).toBe("hall-pick");
    expect(h.session.data.hallMatches).toEqual([ids["Congregation Hall"], ids["Kinor Duvid"]]);
    const list = said(await call("hall-pick"));
    expect(list).toContain("For Congregation Hall, press one.");
    expect(list).toContain("For Kinor Duvid, press two.");
    expect(said(await call("hall-phone-got", { Digits: "8455550000" }))).toContain("Sorry, we could not find that hall.");
    expect(redirect(await call("hall-phone-got", { Digits: "*" }))).toBe("hall-ways");
  });
  it("letters, one press: key 2 (A, B or C) over nine halls asks for the next letter; then a short list with one-digit keys", async () => {
    expect(said(await call("hall-letter"))).toContain("Please press the key with the first letter of the hall name.");
    expect(redirect(await call("hall-letter-got", { Digits: "2" }))).toBe("hall-letter?l=2"); // 13 halls start with A, B or C
    expect(said(await call("hall-letter", {}, "l=2"))).toContain("Please type the next letter of the hall name.");
    expect(redirect(await call("hall-letter-got", { Digits: "8" }, "l=2"))).toBe("hall-pick?l=1"); // A then T: the Ateres halls
    expect(h.session.data.hallMatches).toHaveLength(8);
    const w = said(await call("hall-pick"));
    expect(w).toContain("press one.");
    expect(w).not.toMatch(/press one zero|press zero/);
    expect(redirect(await call("hall-letter-got", { Digits: "7" }))).toBe("hall-pick?l=1"); // S: one hall, its list of one (Abraham, Dec 4)
    expect(h.session.data.hallMatches).toEqual([ids["Sefiyer Hall"]]);
    expect(said(await call("hall-letter-got", { Digits: "9" }))).toContain("Sorry, we could not find that hall.");
    expect(redirect(await call("hall-letter-got", { Digits: "*" }))).toBe("hall-ways");
  });
  it("letters, multi-tap: 2 once = A, twice = B; one or two letters; no match; star", async () => {
    await set("hallLetterMethod", "multi_tap");
    expect(multiTapLetter("2")).toBe("a");
    expect(multiTapLetter("22")).toBe("b");
    expect(multiTapLetter("7777")).toBe("s");
    expect(multiTapLetter("23")).toBeNull();
    expect(hallsByLetters("k", [{ lastName: "Klove Plaza Hall" }, { lastName: "Kinor Duvid" }])).toHaveLength(2);
    expect(said(await call("hall-letter"))).toContain("twice for its second letter");
    expect(redirect(await call("hall-letter-got", { Digits: "55" }))).toBe("hall-pick?l=1"); // K: Kinor Duvid, Klove Plaza Hall
    expect(h.session.data.hallMatches).toEqual([ids["Kinor Duvid"], ids["Klove Plaza Hall"]]);
    expect(redirect(await call("hall-letter-got", { Digits: "2" }))).toBe("hall-pick?l=1"); // A: nine halls, one-digit keys
    expect(h.session.data.hallMatches).toHaveLength(9);
    expect(redirect(await call("hall-letter-got", { Digits: "7" }, "l=a"))).toBe("hall-pick?l=1"); // A then P: Apiryon
    expect(said(await call("hall-letter-got", { Digits: "9" }))).toContain("Sorry, we could not find that hall.");
    expect(redirect(await call("hall-letter-got", { Digits: "*" }))).toBe("hall-ways");
  });
  it("hall names come from the Admin Directory (Klove Plaza Hall, Sefiyer Hall as on the sheet)", async () => {
    const w = said(await call("hall-list"));
    expect(w).toContain("Klove Plaza Hall");
    expect(w).toContain("Sefiyer Hall");
  });
});

describe("Recording Studio item 17: stable hall key numbers on the phone (hallStableKeysOn, Off)", () => {
  it("Off (today): numbered by alphabetical place, as before", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).hallStableKeysOn).toBe(false);
    await set("hallKeyNumbers", JSON.stringify({ [ids["Apiryon Hall"]]: 40 }));
    expect(said(await call("hall-list"))).toContain("For Apiryon Hall, press zero one.");
    expect(redirect(await call("hall-list-choice", { Digits: "01" }))).toBe("hall-pick");
    expect(h.session.data.hallMatches).toEqual([ids["Apiryon Hall"]]);
  });
  it("On: each hall keeps its own number; a test hall added and removed moves nobody", async () => {
    // the Owner saves every hall's number first (Halls tab, Save Key Numbers), as saveHallKeysAction does
    const { assignHallKeys } = await import("@/lib/studio/hall-lists");
    const { hallEntries } = await import("@/lib/ivr/flow");
    await set("hallKeyNumbers", JSON.stringify(assignHallKeys(await hallEntries((await import("@/lib/settings").then((m) => m.getSettings())) as never), { [ids["Apiryon Hall"]]: 40 })));
    await set("hallStableKeysOn", true);
    const w = said(await call("hall-list"));
    expect(w).toContain("For Apiryon Hall, press 4 0.");
    expect(redirect(await call("hall-list-choice", { Digits: "40" }))).toBe("hall-pick");
    expect(h.session.data.hallMatches).toEqual([ids["Apiryon Hall"]]);
    const before = w.match(/For Sefiyer Hall, press (\d \d)\./)![1];
    const [t] = await db.insert(schema.directoryEntries).values({ lastName: "Aaa Test Hall", firstName: "", house: "1", street: "Forest Rd", town: "Monroe", zip: "10950" }).returning();
    const withTest = said(await call("hall-list"));
    expect(withTest).toContain("Aaa Test Hall");
    expect(withTest).toContain(`For Sefiyer Hall, press ${before}.`);
    await db.delete(schema.directoryEntries).where(eq(schema.directoryEntries.id, t.id));
    expect(said(await call("hall-list"))).toContain(`For Sefiyer Hall, press ${before}.`);
    await set("hallStableKeysOn", false);
    await set("hallKeyNumbers", "");
  });
});
