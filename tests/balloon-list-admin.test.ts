import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan 9C item 22 (Abraham, Dec 2, 2026): Phone settings > Jumping Balloons on the Phone: the order of the 12
   recorded balloons and which are read. Owner only, in the settings history, with Undo. Blank = box 153 as recorded. */
const h = vi.hoisted(() => ({
  session: { callSid: "CA22", fromNumber: "+18455550122", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";
import { BALLOON_MENU, balloonMenu, parseBalloonList } from "@/lib/ivr/balloon-menu";
import { saveBalloonListAction, undoBalloonListAction } from "@/app/admin/(app)/phone/settings/balloon-actions";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA22", ...body }, callSid: "CA22", from: "+18455550122" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
/** every balloon on, in the given order of item numbers */
const listForm = (order: string[], off: string[] = []) =>
  form(Object.fromEntries(order.flatMap((n, i) => [[`pos-${n}`, String(i + 1)], ...(off.includes(n) ? [] : [[`on-${n}`, "on"]])])));

let c = 0;
const ids: Record<string, number> = {};
const NUMS = BALLOON_MENU.map((b) => b.number);
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "jumping balloons", sortOrder: 1, active: true }).returning();
  c = cat.id;
  let i = 0;
  for (const b of BALLOON_MENU) {
    const [p] = await db.insert(schema.products).values({ categoryId: c, name: b.name, priceCents: 20000, quantity: 1, sortOrder: ++i, active: true }).returning();
    ids[b.number] = p.id;
  }
});

describe("9C item 22: jumping balloons on the phone", () => {
  it("default is today's: blank, box 153 as recorded", async () => {
    expect((await getSettings()).phoneBalloonList).toBe("");
    expect(balloonMenu({}).map((b) => [b.key, b.number])).toEqual(BALLOON_MENU.map((b) => [b.key, b.number]));
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=1`))).toBe(`balloon?p=${ids["7201"]}`);
  });
  it("a new order: the keys follow it and the balloons are read in it", async () => {
    const order = ["7203", ...NUMS.filter((n) => n !== "7203")];
    await expect(saveBalloonListAction(listForm(order))).rejects.toThrow(/Saved/);
    expect(parseBalloonList((await getSettings()).phoneBalloonList).order[0]).toBe("7203");
    const xml = await call("balloons", {}, `c=${c}`);
    expect(xml).toMatch(/For the Blue-Bounce,<\/Say><Say [^>]*>item seven two zero three<\/Say><Say [^>]*>press 1\./);
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=1`))).toBe(`balloon?p=${ids["7203"]}`);
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=2`))).toBe(`balloon?p=${ids["7201"]}`);
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=4`))).toBe(`balloon?p=${ids["7204"]}`);
  });
  it("a balloon switched off is not read and its key does nothing; the keys after it stay", async () => {
    await expect(saveBalloonListAction(listForm(NUMS, ["7202"]))).rejects.toThrow(/Saved/);
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=2`))).toBe(`balloons?c=${c}`);
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=3`))).toBe(`balloon?p=${ids["7203"]}`);
    expect(balloonMenu({ phoneBalloonList: (await getSettings()).phoneBalloonList }).map((b) => b.number)).not.toContain("7202");
  });
  it("two balloons in one place or a place out of range saves nothing", async () => {
    const before = (await getSettings()).phoneBalloonList;
    const dup = listForm(NUMS);
    dup.set("pos-7202", "1");
    await expect(saveBalloonListAction(dup)).rejects.toThrow(/same place/);
    const bad = listForm(NUMS);
    bad.set("pos-7202", "13");
    await expect(saveBalloonListAction(bad)).rejects.toThrow(/from 1 to 12/);
    expect((await getSettings()).phoneBalloonList).toBe(before);
  });
  it("Undo goes back one save; the list as recorded saves as blank", async () => {
    await expect(undoBalloonListAction()).rejects.toThrow(/Undone/);
    expect(parseBalloonList((await getSettings()).phoneBalloonList).order[0]).toBe("7203");
    await expect(saveBalloonListAction(listForm(NUMS))).rejects.toThrow(/Saved/);
    expect((await getSettings()).phoneBalloonList).toBe("");
  });
  it("Owner only", () => {
    const src = readFileSync("src/app/admin/(app)/phone/settings/balloon-actions.ts", "utf8");
    const fns = src.split("export async function ").slice(1);
    expect(fns).toHaveLength(2);
    for (const f of fns) expect(f.slice(0, 120)).toContain("await requireOwner()");
  });
  it("the list is read in the saved order", async () => {
    const order = [...NUMS].reverse();
    await expect(saveBalloonListAction(listForm(order))).rejects.toThrow(/Saved/);
    const xml = await call("balloons", {}, `c=${c}`);
    expect(xml).toMatch(/For the Bounce-Blast,<\/Say><Say [^>]*>item seven two one two<\/Say><Say [^>]*>press 1\.<\/Say><Say [^>]*>For the Wheel-Thrill,/);
    await expect(saveBalloonListAction(listForm(NUMS))).rejects.toThrow(/Saved/);
  });
});
