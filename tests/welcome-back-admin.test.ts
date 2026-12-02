import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan 9C item 28 (Abraham, Dec 2, 2026): welcome back on/off, earlier calls counted, days back (Phone settings).
   Setup from nov23-welcome-back. Welcome back (Abraham, Nov 23, 2026): only when the caller's LAST call ended with at least one item still in the
   cart. Four calls: item left in the cart, cart cleared, item removed, paid order. Real call sessions (in memory). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { handleCallStatus, handleVoice } from "@/lib/ivr/flow";
import { readFileSync } from "node:fs";
import { getSettings } from "@/lib/settings";
import { welcomeBack } from "@/lib/welcome-back";
import { saveWelcomeBackAction, undoWelcomeBackAction } from "@/app/admin/(app)/phone/settings/welcome-actions";

const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
import { addDays, todayISO } from "@/lib/dates";
import { checkEventDate } from "@/lib/jewish-calendar";
import { holidayWeek } from "@/lib/holiday-rentals";
// Deep check Nov 30 W (time bomb, failed from Dec 30): a plain open Monday to Thursday about a month ahead of the real
// day (the calls check the date against the real clock; a fixed Dec 29, 2026 became a past day)
const DAY = (() => {
  let d = addDays(todayISO(), 30);
  for (;;) {
    const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (wd >= 1 && wd <= 4 && checkEventDate(d).ok && !holidayWeek(d) && checkEventDate(addDays(d, 1)).ok) return d;
    d = addDays(d, 1);
  }
})();
let p = 0;
let n = 0;

async function callFrom(from: string) {
  const sid = `CA928wb${++n}`;
  await handleVoice({ action: "incoming", query: new URLSearchParams(), body: { CallSid: sid, From: from }, callSid: sid, from });
  const step = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, From: from, ...body }, callSid: sid, from });
  return { sid, step };
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Paddle Boats", sortOrder: 3, active: true }).returning();
  const [x] = await db.insert(schema.products).values({ categoryId: c.id, name: "paddle boat", priceCents: 10000, quantity: 5, active: true }).returning();
  p = x.id;
});

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const save = (o: Record<string, string>) => saveWelcomeBackAction(form({ phoneWelcomeBackOn: "on", phoneWelcomeBackCalls: "1", phoneWelcomeBackDays: "0", ...o }));
/** A call that leaves the item in the cart and hangs up; returns the call. */
async function leftCart(from: string, item = p) {
  const a = await callFrom(from);
  await a.step("add", {}, `p=${item}&d=${DAY}&q=1`);
  await handleCallStatus(a.sid, "completed");
  return a;
}
/** A call that hangs up with an empty cart. */
async function emptyCall(from: string) {
  const a = await callFrom(from);
  await handleCallStatus(a.sid, "completed");
}
const hears = async (from: string) => redirect(await (await callFrom(from)).step("book")) === "resume";

describe("9C item 28: welcome back", () => {
  it("defaults are today's", async () => {
    expect(welcomeBack((await getSettings()) as Record<string, unknown>)).toEqual({ on: true, calls: 1, days: 0 });
    await leftCart("+18455550401");
    expect(await hears("+18455550401")).toBe(true);
  });
  it("off: never offered; on again: offered", async () => {
    await expect(save({ phoneWelcomeBackOn: "" })).rejects.toThrow(/Saved/);
    await leftCart("+18455550402");
    expect(await hears("+18455550402")).toBe(false);
    await expect(undoWelcomeBackAction()).rejects.toThrow(/Undone/);
    await leftCart("+18455550402");
    expect(await hears("+18455550402")).toBe(true);
  });
  it("earlier calls counted: 1 (today) misses a cart behind an empty call; 2 finds it", async () => {
    await leftCart("+18455550403");
    await emptyCall("+18455550403");
    expect(await hears("+18455550403")).toBe(false);
    await expect(save({ phoneWelcomeBackCalls: "3" })).rejects.toThrow(/Saved/);
    await leftCart("+18455550404");
    await emptyCall("+18455550404");
    const next = await callFrom("+18455550404");
    expect(redirect(await next.step("book"))).toBe("resume");
    expect(said(await next.step("resume")).join(" ")).toMatch(/^Welcome back!/);
    // the same item and date left on two earlier calls: offered once
    await leftCart("+18455550406");
    await leftCart("+18455550406");
    const twice = await callFrom("+18455550406");
    expect(redirect(await twice.step("book"))).toBe("resume");
    expect(said(await twice.step("resume")).join(" ").match(/paddle boat/gi)?.length).toBe(1);
    await expect(save({})).rejects.toThrow(/Saved/);
  });
  it("days back: a call older than the limit is not offered", async () => {
    await expect(save({ phoneWelcomeBackDays: "2" })).rejects.toThrow(/Saved/);
    const a = await leftCart("+18455550405");
    await db.update(schema.callSessions).set({ startedAt: new Date(Date.now() - 3 * 86_400_000) }).where(eq(schema.callSessions.callSid, a.sid));
    expect(await hears("+18455550405")).toBe(false);
    await expect(save({})).rejects.toThrow(/Saved/);
  });
  it("wrong numbers save nothing", async () => {
    await expect(save({ phoneWelcomeBackCalls: "0" })).rejects.toThrow(/from 1 to 10/);
    await expect(save({ phoneWelcomeBackDays: "-1" })).rejects.toThrow(/from 0 to 365/);
    expect(welcomeBack((await getSettings()) as Record<string, unknown>)).toEqual({ on: true, calls: 1, days: 0 });
  });
  it("Owner only", () => {
    const src = readFileSync("src/app/admin/(app)/phone/settings/welcome-actions.ts", "utf8");
    const fns = src.split("export async function ").slice(1);
    expect(fns).toHaveLength(2);
    for (const f of fns) expect(f.slice(0, 120)).toContain("await requireOwner()");
  });
});
