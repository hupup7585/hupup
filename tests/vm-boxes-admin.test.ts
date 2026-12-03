import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan 9C item 20 (Abraham, Dec 2, 2026): Phone > Voicemail Boxes: which key uses which box, greetings per box for
   open, after hours, Shabbos and Yom Tov, silence, MP3 per box, add / rename / remove (hidden, messages kept) / off,
   Owner only, logged, with Undo. Every default is today's. */
const h = vi.hoisted(() => ({ open: true }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/business-hours", async (orig) => ({ ...(await orig<typeof import("@/lib/business-hours")>()), officeOpenNow: () => h.open }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { boxForKey, mainBox } from "@/lib/voicemail";
import { boxGreeting, parseVmBoxRules } from "@/lib/vm-box-rules";
import { addVmBoxAction, removeVmBoxAction, saveVmBoxAction, saveVmKeysAction, undoVmBoxesAction } from "@/app/admin/(app)/phone/settings/voicemail-boxes/actions";

const SID = "CAvmboxes";
const call = (action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: SID, ...body }, callSid: SID, from: "+18455550147" });
const recordBox = (xml: string) => Number(xml.match(/vm-recorded\?b=(\d+)/)?.[1]);
const text = (k: string) => String((PROMPTS as Record<string, { text?: string }>)[k]?.text ?? "").slice(0, 25);
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const boxForm = (id: number, extra: Record<string, string> = {}) => form({ id: String(id), enabled: "on", maxLengthSec: "120", mp3Email: "on", ...extra });

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T16:00:00Z")); // Tuesday 11 AM ET
  await call("incoming");
});

describe("9C item 20: voicemail boxes", () => {
  it("defaults are today's: blank rules, each key its own box, the phone timer's silence, today's greeting", async () => {
    expect((await getSettings()).vmBoxRules).toBe("");
    expect(parseVmBoxRules("")).toEqual({ boxes: {}, keys: {} });
    const two = await boxForKey("2");
    const xml = await call("vm-greeting-key", { Digits: "#" }, { x: "2" });
    expect(recordBox(xml)).toBe(two.id);
    expect(xml).toMatch(/timeout="6"/);
    h.open = true;
    expect(await call("voicemail", {}, { x: "2" })).toContain(text("vm_greeting"));
  });
  it("a box's own silence and greeting (open and after hours)", async () => {
    const two = await boxForKey("2");
    await expect(saveVmBoxAction(boxForm(two.id, { silence: "12", greetOpen: "vm9_greeting", greetAfter: "vm_greeting" }))).rejects.toThrow(/Saved/);
    expect(await call("vm-greeting-key", { Digits: "#" }, { x: "2" })).toMatch(/timeout="12"/);
    h.open = true;
    expect(await call("voicemail", {}, { x: "2" })).toContain(text("vm9_greeting"));
    h.open = false;
    vi.setSystemTime(new Date("2026-12-02T03:30:00Z")); // Tuesday 10:30 PM ET
    expect(await call("voicemail", {}, { x: "2" })).toContain(text("vm_greeting"));
    h.open = true;
    vi.setSystemTime(new Date("2026-12-01T16:00:00Z"));
  });
  it("Shabbos and Yom Tov greetings are picked by the day's lock", () => {
    const r = { greetShabbos: "a_line", greetYomTov: "b_line", greetOpen: "c_line" };
    expect(boxGreeting(r, "Shabbes")).toBe("a_line");
    expect(boxGreeting(r, "Yom Tov")).toBe("b_line");
    expect(boxGreeting(r, "open")).toBe("c_line");
    expect(boxGreeting({}, "after")).toBeNull();
    const src = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(src).toContain("const lock = bookingLock(calendarNow(), settings);");
  });
  it("add a box and point a key at it: the message goes to the new box; a wrong slot or number saves nothing", async () => {
    await expect(addVmBoxAction(form({ name: "Party Planning" }))).rejects.toThrow(/Added "Party Planning"/);
    const [added] = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.name, "Party Planning"));
    await expect(saveVmKeysAction(form({ "key-2": String(added.id) }))).rejects.toThrow(/Saved/);
    expect(recordBox(await call("vm-greeting-key", { Digits: "#" }, { x: "2" }))).toBe(added.id);
    await expect(saveVmBoxAction(boxForm(added.id, { name: "Party Planning", greetOpen: "nope" }))).rejects.toThrow(/not a recording slot/);
    await expect(saveVmBoxAction(boxForm(added.id, { name: "Party Planning", silence: "99" }))).rejects.toThrow(/Silence/);
    await expect(saveVmBoxAction(boxForm(added.id, { name: "", }))).rejects.toThrow(/needs a name/);
    await expect(saveVmBoxAction(boxForm(added.id, { name: "Parties", notifyEmail: "not-an-email" }))).rejects.toThrow(/email/);
    const [still] = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.id, added.id));
    expect(still.name).toBe("Party Planning");
  });
  it("rename, alerts and MP3 per box are saved; extension boxes keep their line's name", async () => {
    const [added] = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.name, "Party Planning"));
    await expect(saveVmBoxAction(boxForm(added.id, { name: "Parties", notifySms: "(845) 555-0199", notifyEmail: "a@example.com", mp3Text: "on" }))).rejects.toThrow(/Saved/);
    const [row] = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.id, added.id));
    expect([row.name, row.notifySms, row.notifyEmail]).toEqual(["Parties", ["+18455550199"], ["a@example.com"]]);
    expect(parseVmBoxRules((await getSettings()).vmBoxRules).boxes[String(added.id)]).toEqual({ mp3Text: true });
    const two = await boxForKey("2");
    await expect(saveVmBoxAction(boxForm(two.id, { name: "Renamed?" }))).rejects.toThrow(/Saved/);
    expect((await boxForKey("2")).name).toBe(two.name);
    const src = readFileSync("src/lib/voicemail.ts", "utf8");
    expect(src).toContain("rule.mp3Email !== false");
    expect(src).toContain("rule.mp3Text ?? Boolean((await getSettings()).voicemailMms)");
  });
  it("Undo steps back one save at a time (the row and the choices)", async () => {
    const [added] = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.name, "Parties"));
    await expect(undoVmBoxesAction()).rejects.toThrow(/Undone/); // the box 2 save
    await expect(undoVmBoxesAction()).rejects.toThrow(/Undone/); // the Parties save
    const [row] = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.id, added.id));
    expect(row.name).toBe("Party Planning");
    expect(parseVmBoxRules((await getSettings()).vmBoxRules).boxes[String(added.id)]).toBeUndefined();
  });
  it("remove hides and switches off a box (messages kept), keys go back to their own box; Main cannot be removed; Bring Back", async () => {
    const [added] = await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.id, (await db.select().from(schema.voicemailBoxes).where(eq(schema.voicemailBoxes.name, "Party Planning")))[0].id));
    await db.insert(schema.voicemails).values({ boxId: added.id, recordingSid: "RE1", recordingUrl: "https://x/RE1" } as never);
    await expect(removeVmBoxAction(form({ id: String(added.id) }))).rejects.toThrow(/removed from the list/);
    const rules = parseVmBoxRules((await getSettings()).vmBoxRules);
    expect(rules.boxes[String(added.id)]?.removed).toBe(true);
    expect(rules.keys["2"]).toBeUndefined();
    expect((await db.select().from(schema.voicemails).where(eq(schema.voicemails.boxId, added.id))).length).toBe(1);
    const main = await mainBox();
    await expect(removeVmBoxAction(form({ id: String(main.id) }))).rejects.toThrow(/cannot be removed/);
    await expect(removeVmBoxAction(form({ id: String(added.id), bringBack: "1" }))).rejects.toThrow(/back on the list/);
    expect(parseVmBoxRules((await getSettings()).vmBoxRules).boxes[String(added.id)]?.removed).toBeUndefined();
  });
  it("every action is Owner only", () => {
    const src = readFileSync("src/app/admin/(app)/phone/settings/voicemail-boxes/actions.ts", "utf8");
    const fns = src.split("export async function ").slice(1);
    expect(fns).toHaveLength(5);
    for (const f of fns) expect(f.slice(0, 200)).toContain("await requireOwner()");
    expect(readFileSync("src/app/admin/(app)/phone/settings/voicemail-boxes/page.tsx", "utf8")).toContain("await requireOwner()");
  });
});

describe("9C item 20: greeting restarts per box", () => {
  it("a box's own restarts; blank = the phone timer (3)", async () => {
    const two = await boxForKey("2");
    const replay = (x: string) => /<Gather/.test(x);
    expect(replay(await call("vm-greeting-key", { Digits: "5" }, { x: "2", n: "2" }))).toBe(true);
    await expect(saveVmBoxAction(boxForm(two.id, { restarts: "1" }))).rejects.toThrow(/Saved/);
    expect(replay(await call("vm-greeting-key", { Digits: "5" }, { x: "2", n: "1" }))).toBe(false);
    expect(replay(await call("vm-greeting-key", { Digits: "5" }, { x: "2", n: "0" }))).toBe(true);
    await expect(saveVmBoxAction(boxForm(two.id, { restarts: "11" }))).rejects.toThrow(/restarts/);
  });
  it("P83: Review before sending saves per box (the page marks the field; on = the decision, blank)", async () => {
    const two = await boxForKey("2");
    await expect(saveVmBoxAction(boxForm(two.id, { reviewShown: "1" }))).rejects.toThrow(/Saved/);
    expect(parseVmBoxRules((await getSettings()).vmBoxRules).boxes[String(two.id)]?.review).toBe(false);
    await expect(saveVmBoxAction(boxForm(two.id, { reviewShown: "1", review: "on" }))).rejects.toThrow(/Saved/);
    expect(parseVmBoxRules((await getSettings()).vmBoxRules).boxes[String(two.id)]?.review).toBeUndefined();
  });
});
