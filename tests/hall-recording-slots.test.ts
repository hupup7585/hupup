import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Hall recording slots (Hark for Abraham, Dec 4, 2026, phone line first): a slot per hall name, a whole recording for
 * the full hall list and for each short list a letter search gives (its key carries a fingerprint of its exact words),
 * the draft intro, and the read-back confirm (hall_got, then the approved confirm_ending). Simulated calls with the
 * real recording loader: a whole list recording plays instead of the lines; a changed Directory never plays it.
 */
const h = vi.hoisted(() => ({ session: { callSid: "CAhs", fromNumber: "+18455550513", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing" } }));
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

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { fullListText, hallSlots, liveHallSlots, pickHalls, shortListText, shortLists, wholeHallKey } from "@/lib/ivr/hall-slots";
import { wordSlotsFor } from "@/lib/spoken-words";

const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAhs", ...body }, callSid: "CAhs", from: "+18455550513" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const plays = (xml: string) => [...xml.matchAll(/<Play>([^<]+)<\/Play>/g)].map((m) => m[1]);
const HALLS = ["Apiryon Hall", "Ateres Golda Hall", "Bais Rochel Paradise", "Beer Sheva Hall", "Congregation Hall", "Kinor Duvid"];
const ids: Record<string, number> = {};
async function record(key: string) {
  const [r] = await db.insert(schema.promptRecordings).values({ promptKey: key, source: "upload", fileName: "x.mp3", contentType: "audio/mpeg", sizeBytes: 1, complete: true } as never).returning();
  await db.insert(schema.voicePrompts).values({ key, recordingId: r.id } as never).onConflictDoUpdate({ target: schema.voicePrompts.key, set: { recordingId: r.id } as never });
  return r.id as number;
}
async function approve(key: string) {
  await db.insert(schema.voicePrompts).values({ key, approvedAt: new Date() } as never).onConflictDoUpdate({ target: schema.voicePrompts.key, set: { approvedAt: new Date() } as never });
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const rows = await db.insert(schema.directoryEntries).values([
    ...HALLS.map((n, i) => ({ lastName: n, firstName: "", house: String(10 + i), street: "Forest Rd", town: "Monroe", zip: "10950" })),
    { lastName: "Weiss", firstName: "Moshe", house: "5", street: "Forest Rd", town: "Monroe", zip: "10950" },
  ] as never).returning();
  for (const r of rows as { id: number; lastName: string }[]) ids[r.lastName] = r.id;
  await saveSetting("lookupHallKey" as never, "off" as never);
  await saveSetting("hallSearchWays" as never, "list, letters" as never);
  for (const k of ["hall_press", "hall_got", "hall_way_list", "hall_way_letters", "hall_letter_one", "hall_letter_next", "hall_none"]) await approve(k);
});

describe("hall recording slots", () => {
  it("the halls are the Directory entries with no first name, alphabetical (households never)", async () => {
    const rows = await db.select().from(schema.directoryEntries);
    expect(pickHalls(rows, { hallSearchWays: "list" }).map((r) => r.lastName)).toEqual([...HALLS].sort());
    expect(pickHalls(rows, { lookupHallIds: `${ids["Kinor Duvid"]}` }).map((r) => r.lastName)).toEqual(["Kinor Duvid"]);
  });
  it("one name slot per hall, the full list, and the short lists (letter and key), each with its exact words", async () => {
    const slots = await liveHallSlots();
    for (const n of HALLS) expect(slots.find((s) => s.key === `hall:${ids[n]}`)?.text).toBe(n);
    const halls = HALLS.map((n) => ({ id: ids[n], firstName: "", lastName: n })).sort((a, b) => a.lastName.localeCompare(b.lastName));
    const full = slots.find((s) => s.key === wholeHallKey(fullListText(halls)))!;
    expect(full.text).toBe("For Apiryon Hall, press 0 1. For Ateres Golda Hall, press 0 2. For Bais Rochel Paradise, press 0 3. For Beer Sheva Hall, press 0 4. For Congregation Hall, press 0 5. For Kinor Duvid, press 0 6.");
    // letter A: two halls; letter B: two; key 2 (a, b, c): five; one hall alone (K) has no list (it is read back)
    expect(shortLists(halls).map((l) => l.label)).toEqual(["letter A", "letter B", "key 2"]);
    expect(slots.some((s) => s.text === "For Apiryon Hall, press 1. For Ateres Golda Hall, press 2.")).toBe(true);
    // the same words are one slot only
    expect(new Set(slots.map((s) => s.key)).size).toBe(slots.length);
  });
  it("the fingerprint changes with the words (a renamed or added hall never plays an old recording)", () => {
    const a = [{ id: 1, firstName: "", lastName: "Apiryon Hall" }, { id: 2, firstName: "", lastName: "Ateres Golda Hall" }];
    const b = [{ id: 1, firstName: "", lastName: "Apiryon Hall" }, { id: 2, firstName: "", lastName: "Ateres Golda" }];
    expect(wholeHallKey(shortListText(a))).not.toBe(wholeHallKey(shortListText(b)));
    expect(hallSlots([a[0]]).some((s) => s.key.startsWith("whole_hall:"))).toBe(false);
  });
  it("a recorded hall name plays in its lines", () => {
    expect(wordSlotsFor("Kinor Duvid", [], [{ id: 7, name: "Kinor Duvid" }])).toEqual(["hall:7"]);
    expect(wordSlotsFor("Kinor Duvid", [], [])).not.toEqual(["hall:7"]);
  });
  it("the full list: line by line until its whole recording exists, then the recording", async () => {
    let xml = await call("hall-list");
    expect(said(xml)).toContain("For Apiryon Hall, press 0 1.");
    const halls = HALLS.map((n) => ({ id: ids[n], firstName: "", lastName: n })).sort((a, b) => a.lastName.localeCompare(b.lastName));
    const id = await record(wholeHallKey(fullListText(halls)));
    xml = await call("hall-list");
    expect(said(xml)).not.toContain("For Apiryon Hall");
    expect(plays(xml).some((u) => u.includes(String(id)))).toBe(true);
  });
  it("a short list from a letter search plays its own whole recording", async () => {
    h.session.data = { hallMatches: [ids["Apiryon Hall"], ids["Ateres Golda Hall"]] };
    expect(said(await call("hall-pick"))).toContain("For Apiryon Hall, press 1. For Ateres Golda Hall, press 2.");
    const id = await record(wholeHallKey("For Apiryon Hall, press 1. For Ateres Golda Hall, press 2."));
    const xml = await call("hall-pick");
    expect(said(xml)).not.toContain("For Apiryon Hall");
    expect(plays(xml).some((u) => u.includes(String(id)))).toBe(true);
  });
  it("the intro is a draft: silent until approved, then before the list", async () => {
    expect(PROMPTS.hall_list_intro.pending).toBe(true);
    h.session.data = { hallMatches: [ids["Bais Rochel Paradise"], ids["Beer Sheva Hall"]] };
    expect(said(await call("hall-pick"))).not.toContain(PROMPTS.hall_list_intro.text);
    await approve("hall_list_intro");
    const x = said(await call("hall-pick"));
    expect(x.indexOf(PROMPTS.hall_list_intro.text)).toBeGreaterThanOrEqual(0);
    expect(x.indexOf(PROMPTS.hall_list_intro.text)).toBeLessThan(x.indexOf("For Bais Rochel Paradise"));
    await db.update(schema.voicePrompts).set({ approvedAt: null } as never).where(eq(schema.voicePrompts.key, "hall_list_intro"));
  });
  it("the read-back confirm: hall_got, the address, then the approved confirm ending", async () => {
    h.session.data = { hallMatches: [ids["Kinor Duvid"]] };
    const x = said(await call("hall-pick"));
    expect(x).toContain("We found Kinor Duvid.");
    expect(x).toContain(PROMPTS.confirm_ending.text.split(".")[0]);
  });
});
