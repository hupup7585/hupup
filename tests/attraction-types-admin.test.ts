import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * New plan 9C item 23 (Abraham, Dec 2, 2026): add, remove and reorder the attractions on main-menu keys 2 and 6
 * (Phone settings). Each menu is one line naming every attraction and its key, so it follows the Owner's list only once
 * its words say exactly that list; until then today's 1, 2, 3 stay. Simulated calls on an in-memory database.
 */
const h = vi.hoisted(() => ({ prompts: {} as Record<string, unknown>, cat: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/jewish-calendar", async (orig) => ({ ...(await orig<typeof import("@/lib/jewish-calendar")>()), isShabbosOrYomTov: () => false }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.prompts }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => true, lateHoursToday: () => null }));
vi.mock("@/lib/hours-schedule", async (orig) => ({ ...(await orig<typeof import("@/lib/hours-schedule")>()), lineOpen: () => true }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { readFileSync } from "node:fs";
import { handleVoice } from "@/lib/ivr/flow";
import { getSettings } from "@/lib/settings";
import { attractionMenuWords } from "@/lib/attraction-lines";
import { saveAttractionLinesAction, saveAttractionTypesAction, undoAttractionTypesAction } from "@/app/admin/(app)/phone/settings/attraction-actions";

const SID = "CA924";
const call = (action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: SID, ...body }, callSid: SID, from: "+18455550924" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const types = (v: string) => {
  const f = new FormData();
  f.set("phoneAttractionTypes", v);
  return f;
};

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const { db, schema } = await import("@/lib/db");
  const [c] = await db.insert(schema.categories).values({ name: "Water Slides", ivrDigit: null, sortOrder: 4, active: true }).returning();
  await db.insert(schema.products).values({ categoryId: c.id, name: "Big Splash", priceCents: 9000, quantity: 1, active: true });
  h.cat = c.id;
  await call("incoming");
});
beforeEach(() => {
  h.prompts = {};
});

describe("9C item 23: attractions on keys 2 and 6", () => {
  it("default: 1, 2, 3 as today", async () => {
    expect((await getSettings()).phoneAttractionTypes).toBe("");
    expect(redirect(await call("attraction-choice", { Digits: "3" }, { m: "i" }))).toBe("attraction?m=i&t=3");
    expect(redirect(await call("attraction-choice", { Digits: "4" }, { m: "l" }))).toBe("learn?again=1");
  });
  it("a new order with an added attraction: saved, but today's keys stay until each menu's words say it", async () => {
    await expect(saveAttractionTypesAction(types(`3\n1\nc${h.cat}`))).rejects.toThrow(/Saved/);
    expect((await getSettings()).phoneAttractionTypes).toBe(`3\n1\nc${h.cat}`);
    expect(redirect(await call("attraction-choice", { Digits: "1" }, { m: "i" }))).toBe("attraction?m=i&t=1");
    expect(redirect(await call("attraction-choice", { Digits: "3" }, { m: "l" }))).toBe("attraction?m=l&t=3");
  });
  it("once the key 6 line says the list, key 6 follows it (key 2 still today's)", async () => {
    const words = attractionMenuWords(["3", "1", `c${h.cat}`], "l", { [`c${h.cat}`]: "water slides" });
    expect(words).toBe("For paddle boats, press 1. For jumping balloons, press 2. For water slides, press 3.");
    h.prompts = { attraction_choice: { text: words } };
    expect(redirect(await call("attraction-choice", { Digits: "1" }, { m: "l" }))).toBe("attraction?m=l&t=3");
    expect(redirect(await call("attraction-choice", { Digits: "3" }, { m: "l" }))).toBe(`attraction?m=l&t=c${h.cat}`);
    expect(redirect(await call("attraction-choice", { Digits: "1" }, { m: "i" }))).toBe("attraction?m=i&t=1");
  });
  it("the added attraction: key 6 says its items; key 2 with no instructions chosen rings customer service", async () => {
    expect(said(await call("attraction", {}, { m: "l", t: `c${h.cat}` }))).toContain("Big Splash");
    expect(redirect(await call("attraction", {}, { m: "i", t: `c${h.cat}` }))).toBe("ring?k=4");
    // its own lines can be chosen like the others
    const f = new FormData();
    f.set(`instr-c${h.cat}`, "instr_laser_1");
    await expect(saveAttractionLinesAction(f)).rejects.toThrow(/Saved/);
    expect(redirect(await call("attraction", {}, { m: "i", t: `c${h.cat}` }))).not.toBe("ring?k=4");
  });
  it("a removed or unknown added attraction is not reachable by a typed link", async () => {
    expect(redirect(await call("attraction", {}, { m: "l", t: "c999" }))).not.toContain("c999");
  });
  it("bad lists save nothing; Undo goes back", async () => {
    await expect(saveAttractionTypesAction(types("4"))).rejects.toThrow(/is not 1, 2, 3/);
    await expect(saveAttractionTypesAction(types("c999"))).rejects.toThrow(/is not 1, 2, 3/);
    await expect(saveAttractionTypesAction(types(""))).rejects.toThrow(/at least one/);
    await expect(undoAttractionTypesAction()).rejects.toThrow(/Undone/);
    expect((await getSettings()).phoneAttractionTypes).toBe("");
  });
  it("Owner only", () => {
    const fns = readFileSync("src/app/admin/(app)/phone/settings/attraction-actions.ts", "utf8").split("export async function ").slice(1);
    expect(fns).toHaveLength(4);
    for (const f of fns) expect(f.slice(0, 120)).toContain("await requireOwner()");
  });
});
