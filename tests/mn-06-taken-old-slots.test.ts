import { beforeAll, describe, expect, it, vi } from "vitest";

/* MN-06 (owner options, Dec 3, 2026): the older item-taken lines on key 2 (takenOldSlots). as_today (default) = they
 * play as today; retire = never played (shown Not Used in the Recordings library), the newer approved line plays;
 * fallback = the newer line when it has a recording, else the older one. No newer approved key 2 line exists yet, so
 * retire is refused by Admin; the code path is built and tested here (also with a fabricated replacement list). */
const h = vi.hoisted(() => ({
  session: { callSid: "CAmn06", fromNumber: "+18455550606", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { reserveItem } from "@/lib/orders";
import { handleVoice } from "@/lib/ivr/flow";
import { SETTING_DEFAULTS, clearSettingsCache } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";
import { saveDraft, publishDraft } from "@/lib/config-versions";
import { recordingLibrary, libraryStatus } from "@/lib/recording-library";
import { TAKEN_OLD_SLOTS, TAKEN_REPLACEMENTS, takenNotUsed, takenOldRefusal, takenSlotToPlay } from "@/lib/taken-old-slots";

const call = (action: string, q: Record<string, string> = {}) => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAmn06" }, callSid: "CAmn06", from: "+18455550606" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&")).join(" ");
const set = async (value: string) => {
  await db.insert(schema.appSettings).values({ key: "takenOldSlots", value: value as never }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: value as never } });
  clearSettingsCache();
};
const book = async (productId: number, date: string) => {
  const r = await reserveItem({ orderId: null, productId, qty: 1, eventDate: date, channel: "POS", status: "CONFIRMED" });
  if (!r.ok) throw new Error(`could not book ${productId} on ${date}`);
};
const oldWords = [/the day before\. To choose that day/, /the day after\. To choose that day/, /The nearest date (before|after) your date is/];

let big = 0, small = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const made = await db
    .insert(schema.products)
    .values([
      { categoryId: c.id, name: "Little Hop", priceCents: 15000, quantity: 1, active: true, sortOrder: 1, sizeOrder: 1 },
      { categoryId: c.id, name: "Mega Slide", priceCents: 30000, quantity: 1, active: true, sortOrder: 3, sizeOrder: 3 },
    ])
    .returning();
  [small, big] = made.map((x) => x.id);
  await book(big, "2027-01-19"); // a Tuesday: the day before and after are free
  for (const d of ["2027-02-01", "2027-02-02", "2027-02-03"]) await book(small, d); // nearest dates before and after
});

describe("MN-06 the choice (pure)", () => {
  const fake = Object.fromEntries(TAKEN_OLD_SLOTS.map((k) => [k, `${k}_new`]));
  const rec = (k: string) => k.endsWith("_new");
  it("starts as today; three answers in the settings list", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).takenOldSlots).toBe("as_today");
    expect(configDefs().find((x) => x.key === "takenOldSlots")!.choices).toEqual(["as_today", "retire", "fallback"]);
  });
  it("as_today plays every older line; retire never does (newer line, or nothing); fallback the newer line when recorded", () => {
    for (const k of TAKEN_OLD_SLOTS) {
      expect(takenSlotToPlay(k, "as_today", rec, fake)).toBe(k);
      expect(takenSlotToPlay(k, "retire", rec, fake)).toBe(`${k}_new`);
      expect(takenSlotToPlay(k, "retire", () => false, TAKEN_REPLACEMENTS)).toBeNull();
      expect(takenSlotToPlay(k, "fallback", rec, fake)).toBe(`${k}_new`);
      expect(takenSlotToPlay(k, "fallback", () => false, fake)).toBe(k);
      expect(takenSlotToPlay(k, "fallback", rec, TAKEN_REPLACEMENTS)).toBe(k);
    }
  });
  it("no approved replacement exists in the code yet, so retire is refused; with replacements it is allowed", () => {
    expect(Object.values(TAKEN_REPLACEMENTS).every((v) => v === null)).toBe(true);
    expect(takenOldRefusal("retire")).toMatch(/cannot be turned on yet/);
    expect(takenOldRefusal("retire", fake)).toBeNull();
    expect(takenOldRefusal("fallback")).toBeNull();
    expect(takenOldRefusal("as_today")).toBeNull();
  });
  it("Recordings library: Not Used only under retire", () => {
    const lib = recordingLibrary().filter((e) => (TAKEN_OLD_SLOTS as readonly string[]).includes(e.key));
    expect(lib.length).toBe(5);
    for (const e of lib) {
      expect(libraryStatus(e, new Set(), new Set(), takenNotUsed("as_today"))).toBe("waiting");
      expect(libraryStatus(e, new Set(), new Set(), takenNotUsed("retire"))).toBe("unused");
    }
  });
  it("Admin refuses to publish retire; the phone stays as today", async () => {
    const d = await saveDraft("takenOldSlots", "retire", null, "test");
    await expect(publishDraft("takenOldSlots", d.id, null)).rejects.toThrow(/cannot be turned on yet/);
    clearSettingsCache();
  });
});

describe("MN-06 on the phone line (nearest days screen)", () => {
  it("default and fallback: the older lines, exactly as today", async () => {
    const a = await call("nearest-date", { p: String(big), d: "2027-01-19" });
    const b = await call("nearest-date", { p: String(small), d: "2027-02-02" });
    expect(said(a)).toContain("The Mega Slide is available on Monday, January eighteenth, the day before. To choose that day, press 1.");
    expect(said(b)).toContain("The nearest date before your date is Sunday, January thirty-first. To choose it, press 1.");
    await set("as_today");
    expect(await call("nearest-date", { p: String(big), d: "2027-01-19" })).toBe(a);
    await set("fallback");
    expect(await call("nearest-date", { p: String(big), d: "2027-01-19" })).toBe(a);
    expect(await call("nearest-date", { p: String(small), d: "2027-02-02" })).toBe(b);
  });
  it("retire (set directly, bypassing the Admin refusal): no older line is reachable", async () => {
    await set("retire");
    for (const xml of [await call("nearest-date", { p: String(big), d: "2027-01-19" }), await call("nearest-date", { p: String(small), d: "2027-02-02" })]) {
      for (const w of oldWords) expect(said(xml)).not.toMatch(w);
    }
    await set("as_today");
  });
});
