import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Hall recording slots (Abraham, Dec 4, 2026, his approved words, for Hark's Puck recordings): the intro "Please select
 * the hall for your event.", the full list as one recording ("For {hall}, press {zero one}."), one list per starting
 * letter with one-digit keys (a hall alone too; The Palm Hall under P and T), the read-back "You chose {hall}." with
 * "{house number and street}, Monroe." and "If this is correct, press 1. To choose another hall, press 2." (confirm_ending
 * unchanged). Fixed key names; a whole recording plays only for the exact words it was recorded for. Simulated calls.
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

import { db, schema } from "@/lib/db";
import { clearSettingsCache, saveSetting } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { hallAddressText, hallSlots, letterLists, liveHallSlots, nameStarts, pickHalls } from "@/lib/ivr/hall-slots";
import { wordSlotsFor } from "@/lib/spoken-words";

const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAhs", ...body }, callSid: "CAhs", from: "+18455550513" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const plays = (xml: string) => [...xml.matchAll(/<Play>([^<]+)<\/Play>/g)].map((m) => m[1]);
const redirect = (xml: string) => /\/api\/voice\/([^<]+)<\/Redirect>/.exec(xml)?.[1]?.replace(/&amp;/g, "&");
const HALLS = ["Apiryon Hall", "Ateres Golda Hall", "Bais Rochel Paradise", "Kinor Duvid", "The Palm Hall"];
const ids: Record<string, number> = {};
async function record(key: string, wording: string) {
  const [r] = await db.insert(schema.promptRecordings).values({ promptKey: key, source: "upload", fileName: "x.mp3", contentType: "audio/mpeg", sizeBytes: 1, complete: true, wording } as never).returning();
  await db.insert(schema.promptRecordingChunks).values({ recordingId: r.id, idx: 0, data: Buffer.from([1]) } as never);
  await db.insert(schema.voicePrompts).values({ key, recordingId: r.id } as never).onConflictDoUpdate({ target: schema.voicePrompts.key, set: { recordingId: r.id } as never });
  return r.id as number;
}
async function approve(key: string) {
  await db.insert(schema.voicePrompts).values({ key, approvedAt: new Date() } as never).onConflictDoUpdate({ target: schema.voicePrompts.key, set: { approvedAt: new Date() } as never });
}
const FULL = "For Apiryon Hall, press zero one. For Ateres Golda Hall, press zero two. For Bais Rochel Paradise, press zero three. For Kinor Duvid, press zero four. For The Palm Hall, press zero five.";

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const rows = await db.insert(schema.directoryEntries).values([
    ...HALLS.map((n, i) => ({ lastName: n, firstName: "", house: String(18 + i), street: i === 0 ? "Getzil Berger Blvd" : "Forest Rd", town: "Monroe", zip: "10950" })),
    { lastName: "Weiss", firstName: "Moshe", house: "5", street: "Forest Rd", town: "Monroe", zip: "10950" },
  ] as never).returning();
  for (const r of rows as { id: number; lastName: string }[]) ids[r.lastName] = r.id;
  await saveSetting("lookupHallKey" as never, "off" as never);
  await saveSetting("hallSearchWays" as never, "list, letters" as never);
  await saveSetting("hallLetterMethod" as never, "multi_tap" as never);
  clearSettingsCache?.();
  for (const k of ["hall_way_list", "hall_way_letters", "hall_letter_tap", "hall_letter_next", "hall_none", "lookup_hall"]) await approve(k);
});

describe("hall recording slots, Abraham's approved words", () => {
  it("the approved lines: intro, row, read-back and its own ending (confirm_ending unchanged)", () => {
    expect(PROMPTS.hall_list_intro.text).toBe("Please select the hall for your event.");
    expect(PROMPTS.hall_press.text).toBe("For {hall}, press {key}.");
    expect(PROMPTS.hall_you_chose.text).toBe("You chose {hall}.");
    expect(PROMPTS.hall_confirm_end.text).toBe("If this is correct, press 1. To choose another hall, press 2.");
    expect(PROMPTS.confirm_ending.text).toBe("If that is correct, press 1. To try again, press 2.");
    for (const k of ["hall_list_intro", "hall_press", "hall_you_chose", "hall_confirm_end"] as const) expect((PROMPTS[k] as { pending?: boolean }).pending).toBeUndefined();
  });

  it("starting letters: The Palm Hall under T and P", () => {
    expect(nameStarts("The Palm Hall")).toEqual(["t", "p"]);
    expect(nameStarts("Kinor Duvid")).toEqual(["k"]);
  });

  it("the slots: names, the full list (two-digit keys in words), a list per letter (a hall alone too), addresses", async () => {
    const slots = await liveHallSlots();
    const by = (k: string) => slots.find((s) => s.key === k)?.text;
    for (const n of HALLS) expect(by(`hall:${ids[n]}`)).toBe(n);
    expect(by("whole_hall_list")).toBe(FULL);
    expect(by("whole_hall_letter_a")).toBe("For Apiryon Hall, press one. For Ateres Golda Hall, press two.");
    expect(by("whole_hall_letter_b")).toBe("For Bais Rochel Paradise, press one.");
    expect(by("whole_hall_letter_k")).toBe("For Kinor Duvid, press one.");
    expect(by("whole_hall_letter_p")).toBe("For The Palm Hall, press one.");
    expect(by("whole_hall_letter_t")).toBe("For The Palm Hall, press one.");
    expect(slots.some((s) => s.key === "whole_hall_letter_z")).toBe(false);
    expect(by(`hall_address:${ids["Apiryon Hall"]}`)).toBe("eighteen Getzil Berger Boulevard, Monroe.");
    expect(by(`hall_address:${ids["Kinor Duvid"]}`)).toBe("twenty one Forest Road, Monroe.");
    expect(new Set(slots.map((s) => s.key)).size).toBe(slots.length);
    expect(slots.some((s) => s.key === `hall:${ids.Weiss}`)).toBe(false); // households never
  });

  it("over nine halls on a letter: no list for it (the caller types the next letter)", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, firstName: "", lastName: `Hall ${String.fromCharCode(97 + i)}` }));
    expect(letterLists(many).some((l) => l.letter === "h")).toBe(false);
    expect(hallSlots(many).some((s) => s.key === "whole_hall_letter_h")).toBe(false);
  });

  it("the address in words, and halls are picked as before", async () => {
    expect(hallAddressText({ house: "18", street: "Getzil Berger Blvd" })).toBe("eighteen Getzil Berger Boulevard, Monroe.");
    const rows = await db.select().from(schema.directoryEntries);
    expect(pickHalls(rows, { hallSearchWays: "list" }).map((r) => r.lastName)).toEqual([...HALLS].sort());
  });

  it("a recorded hall name plays in its lines", () => {
    expect(wordSlotsFor("Kinor Duvid", [], [{ id: 7, name: "Kinor Duvid" }])).toEqual(["hall:7"]);
  });

  it("simulated call, full list: intro, then line by line; the recording once made for these exact words; never for old words", async () => {
    let xml = await call("hall-list");
    expect(said(xml)).toContain("Please select the hall for your event.");
    expect(said(xml)).toContain("For Apiryon Hall, press zero one.");
    const old = await record("whole_hall_list", FULL.replace("Kinor Duvid", "Kinor David"));
    xml = await call("hall-list");
    expect(plays(xml).some((u) => u.includes(String(old)))).toBe(false);
    expect(said(xml)).toContain("For Apiryon Hall, press zero one.");
    const id = await record("whole_hall_list", FULL);
    xml = await call("hall-list");
    expect(said(xml)).not.toContain("For Apiryon Hall");
    expect(plays(xml).some((u) => u.includes(String(id)))).toBe(true);
    expect(redirect(await call("hall-list-choice", { Digits: "04" }))).toBe("hall-pick");
    expect(h.session.data.hallMatches).toEqual([ids["Kinor Duvid"]]);
  });

  it("simulated call, letters: P gives The Palm Hall's list of one; its recording plays; key 1 goes to the read-back", async () => {
    expect(redirect(await call("hall-letter-got", { Digits: "7" }))).toBe("hall-pick?l=1");
    let xml = await call("hall-pick", {}, "l=1");
    expect(said(xml)).toContain("Please select the hall for your event.");
    expect(said(xml)).toContain("For The Palm Hall, press one.");
    const id = await record("whole_hall_letter_p", "For The Palm Hall, press one.");
    xml = await call("hall-pick", {}, "l=1");
    expect(plays(xml).some((u) => u.includes(String(id)))).toBe(true);
    expect(redirect(await call("hall-pick-choice", { Digits: "1" }, "n=1&l=1"))).toBe("hall-pick");
    expect(h.session.data.hallMatches).toEqual([ids["The Palm Hall"]]);
    // T gives the same hall
    expect(redirect(await call("hall-letter-got", { Digits: "8" }))).toBe("hall-pick?l=1");
    expect(h.session.data.hallMatches).toEqual([ids["The Palm Hall"]]);
  });

  it("simulated call, read-back: You chose, the address, the hall ending; 1 uses the hall, 2 chooses another hall", async () => {
    h.session.data = { hallMatches: [ids["Apiryon Hall"]] };
    let xml = await call("hall-pick");
    const x = said(xml);
    expect(x).toContain("You chose Apiryon Hall.");
    expect(x).toContain("eighteen Getzil Berger Boulevard, Monroe.");
    expect(x).toContain("If this is correct, press 1. To choose another hall, press 2.");
    expect(x).not.toContain(PROMPTS.confirm_ending.text);
    const id = await record(`hall_address:${ids["Apiryon Hall"]}`, "eighteen Getzil Berger Boulevard, Monroe.");
    xml = await call("hall-pick");
    expect(plays(xml).some((u) => u.includes(String(id)))).toBe(true);
    expect(said(xml)).not.toContain("Getzil Berger");
    expect(redirect(await call("hall-pick-choice", { Digits: "2" }, "n=1"))).toBe("hall-ways");
    const used = await call("hall-pick-choice", { Digits: "1" }, "n=1");
    expect(used).not.toContain("hall-pick");
    expect(h.session.data.hallName).toBe("Apiryon Hall");
  });
});
