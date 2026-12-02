import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan 9C item 23 (Abraham, Dec 2, 2026): Phone settings > Key 2 and Key 6: Recordings per Attraction. Owner only,
   in the settings history, with Undo; blank = today's lines. Setup from nov25-laser-instructions. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { readFileSync } from "node:fs";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { getSettings } from "@/lib/settings";
import { attractionLines, parseAttractionLines } from "@/lib/attraction-lines";
import { saveAttractionLinesAction, undoAttractionLinesAction } from "@/app/admin/(app)/phone/settings/attraction-actions";

const SID = "CA923";
const call = (action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: SID, ...body }, callSid: SID, from: "+18455550923" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'").replace(/&amp;/g, "&"));
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const TODAY = { "instr-1": "instr_balloons", "learn-1": "learn_balloons", "instr-2": "instr_laser_1, instr_laser_2, instr_laser_3", "learn-2": "learn_laser", "instr-3": "instr_paddle", "learn-3": "learn_paddle" };

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await call("incoming");
});

describe("9C item 23: recordings per attraction", () => {
  it("default is today's", async () => {
    expect((await getSettings()).phoneAttractionLines).toBe("");
    expect(attractionLines({}, "2")).toEqual({ instr: ["instr_laser_1", "instr_laser_2", "instr_laser_3"], learn: "learn_laser" });
    const s = said(await call("attraction", {}, { m: "i", t: "2" }));
    expect(s[0]).toBe(PROMPTS.instr_laser_1.text);
    expect(s[2]).toBe(PROMPTS.instr_laser_3.text);
  });
  it("today's lines saved as they are keep the setting blank", async () => {
    await expect(saveAttractionLinesAction(form(TODAY))).rejects.toThrow(/Saved/);
    expect((await getSettings()).phoneAttractionLines).toBe("");
  });
  it("laser instructions as parts 1 and 3 only; the learn line for paddle boats from another slot", async () => {
    await expect(saveAttractionLinesAction(form({ ...TODAY, "instr-2": "instr_laser_1, instr_laser_3", "learn-3": "learn_laser" }))).rejects.toThrow(/Saved/);
    expect(parseAttractionLines((await getSettings()).phoneAttractionLines)).toEqual({ "2": { instr: ["instr_laser_1", "instr_laser_3"] }, "3": { learn: "learn_laser" } });
    const s = said(await call("attraction", {}, { m: "i", t: "2" }));
    expect(s[0]).toBe(PROMPTS.instr_laser_1.text);
    expect(s[1]).toBe(PROMPTS.instr_laser_3.text);
    expect(said(await call("attraction", {}, { m: "l", t: "3" }))[0]).toBe(PROMPTS.learn_laser.text);
  });
  it("a chosen slot still waiting for approval: instructions ring customer service, as today", async () => {
    await expect(saveAttractionLinesAction(form({ ...TODAY, "instr-2": "instr_balloons" }))).rejects.toThrow(/Saved/);
    expect(redirect(await call("attraction", {}, { m: "i", t: "2" }))).toBe("ring?k=4");
  });
  it("a name that is not a recording slot saves nothing; Undo steps back one save", async () => {
    const before = (await getSettings()).phoneAttractionLines;
    await expect(saveAttractionLinesAction(form({ ...TODAY, "learn-1": "no_such_line" }))).rejects.toThrow(/not a recording slot/);
    expect((await getSettings()).phoneAttractionLines).toBe(before);
    await expect(undoAttractionLinesAction()).rejects.toThrow(/Undone/);
    expect(parseAttractionLines((await getSettings()).phoneAttractionLines)["2"]?.instr).toEqual(["instr_laser_1", "instr_laser_3"]);
  });
  it("Owner only", () => {
    const src = readFileSync("src/app/admin/(app)/phone/settings/attraction-actions.ts", "utf8");
    const fns = src.split("export async function ").slice(1);
    expect(fns).toHaveLength(4); // the recordings and the attractions themselves (item 23)
    for (const f of fns) expect(f.slice(0, 120)).toContain("await requireOwner()");
  });
});
