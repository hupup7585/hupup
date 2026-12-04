import { beforeAll, describe, expect, it, vi } from "vitest";

/* PH-28 (Dec 2, 2026): lookup screen 1, key 4 "To find an address for a hall, press 4." Off today; say the name, a
   list, the first letters, or customer service, each only once its own words are approved. */
const h = vi.hoisted(() => ({ session: { callSid: "CAhall", fromNumber: "+18455550313", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" } }));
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

import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";

const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAhall", ...body }, callSid: "CAhall", from: "+18455550313" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const WORDS = ["hall_say", "hall_letters", "hall_got", "hall_press", "hall_none"] as const;
const approveAll = () => ((globalThis as { __ov?: object }).__ov = Object.fromEntries(WORDS.map((k) => [k, { text: (PROMPTS as Record<string, { text: string }>)[k].text, approvedAt: new Date() }])));
const drafts = () => ((globalThis as { __ov?: object }).__ov = {});
let kerenId = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const rows = await db.insert(schema.directoryEntries).values([
    { lastName: "Keren Yoel Moshe", firstName: "", house: "55", street: "Forest Rd", town: "Monroe", zip: "10950" },
    { lastName: "Bais Yosef Hall", firstName: "", house: "10", street: "Garfield Rd", town: "Monroe", zip: "10950" },
    { lastName: "Cohen", firstName: "Moshe", house: "7", street: "Satmar Dr", town: "Monroe", zip: "10950", phone: "+18455550101" },
  ]).returning();
  kerenId = rows[0].id;
});

describe("PH-28: key 4 for a hall", () => {
  it("(a) off by default: key 4 not on the menu and not a choice", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).lookupHallKey).toBe("off");
    approveAll();
    expect(await call("addr-lookup")).not.toContain("hall, press 4");
    const x = await call("addr-lookup-choice", { Digits: "4" });
    expect(x).toContain("not a valid selection");
  });
  it("a chosen way stays off while its words are drafts", async () => {
    await saveSetting("lookupHallKey" as never, "speech" as never);
    drafts();
    expect(await call("addr-lookup")).not.toContain("hall, press 4");
    approveAll();
    expect(await call("addr-lookup")).toContain("To find an address for a hall, press 4.");
    expect(redirect(await call("addr-lookup-choice", { Digits: "4" }))).toBe("hall-find");
  });
  it("(b) say the name: \"Keren Yoel Moshe\" read back with 55 Forest Road and the confirm ending; 1 uses it", async () => {
    h.session.data = {};
    const ask = await call("hall-find");
    expect(ask).toContain("Please say the name of the hall.");
    expect(ask).toContain('input="speech"');
    expect(redirect(await call("hall-heard", { SpeechResult: "keren yoel moshe" }))).toBe("hall-pick");
    const pick = await call("hall-pick");
    expect(pick).toContain("You chose Keren Yoel Moshe.");
    expect(pick).toMatch(/fifty five|55/);
    expect(pick).toMatch(/Forest Road|forest/i);
    expect(pick).toContain("If this is correct, press 1. To choose another hall, press 2.");
    expect(redirect(await call("hall-pick-choice", { Digits: "2" }, "n=1"))).toBe("hall-find");
    expect(redirect(await call("hall-pick-choice", { Digits: "1" }, "n=1"))).toBe("addr-check?dir=1");
    expect(h.session.data).toMatchObject({ house: "55", street: "Forest Rd", zip: "10950", hallName: "Keren Yoel Moshe" });
  });
  it("(b) no match: the no-hall line and back to the lookup menu", async () => {
    h.session.data = {};
    const x = await call("hall-heard", { SpeechResult: "zzzz qqqq" });
    expect(x).toContain("Sorry, we could not find that hall.");
    expect(redirect(x)).toBe("addr-lookup");
  });
  it("(c) list: every hall with its key, families are not halls", async () => {
    await saveSetting("lookupHallKey" as never, "list" as never);
    h.session.data = {};
    expect(redirect(await call("hall-find"))).toBe("hall-pick");
    const x = await call("hall-pick");
    expect(x).toContain("For Bais Yosef Hall, press one.");
    expect(x).toContain("For Keren Yoel Moshe, press two.");
    expect(x).not.toContain("Cohen");
    // picked from the list: the read-back next (Abraham, Dec 4, 2026), then 1 uses it
    expect(redirect(await call("hall-pick-choice", { Digits: "2" }, "n=2"))).toBe("hall-pick");
    expect(await call("hall-pick")).toContain("You chose Keren Yoel Moshe.");
    expect(redirect(await call("hall-pick-choice", { Digits: "1" }, "n=1"))).toBe("addr-check?dir=1");
    expect(h.session.data.house).toBe("55");
  });
  it("(d) first letters: K E R E = 5373 finds Keren Yoel Moshe", async () => {
    await saveSetting("lookupHallKey" as never, "letters" as never);
    h.session.data = {};
    expect(await call("hall-find")).toContain("type the first letters of the hall name");
    expect(redirect(await call("hall-heard", { Digits: "5373" }))).toBe("hall-pick");
    expect(h.session.data.hallMatches).toEqual([kerenId]);
    expect(await call("hall-heard", { Digits: "999" })).toContain("could not find that hall");
  });
  it("(e) customer service: key 4 rings customer service with no new words", async () => {
    await saveSetting("lookupHallKey" as never, "cs" as never);
    drafts();
    expect(await call("addr-lookup")).toContain("To find an address for a hall, press 4.");
    expect(redirect(await call("addr-lookup-choice", { Digits: "4" }))).toMatch(/^(ring\?k=4|cs-closed)$/);
  });
  it("the halls list can name entry numbers", async () => {
    await saveSetting("lookupHallKey" as never, "list" as never);
    await saveSetting("lookupHallIds" as never, String(kerenId) as never);
    approveAll();
    h.session.data = {};
    await call("hall-find");
    expect(h.session.data.hallMatches).toEqual([kerenId]);
    await saveSetting("lookupHallIds" as never, "" as never);
    await saveSetting("lookupHallKey" as never, "off" as never);
  });
});
