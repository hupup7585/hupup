import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * New plan 9C item 22 (Abraham, Dec 2, 2026): the quantity question per category, with a highest number (Phone
 * settings). Off by default (every item goes in as one, as today). The question (qty_ask) is a draft: the live line
 * never asks until Abraham approves it; preview asks. In-memory database; simulated calls.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CA922", fromNumber: "+18455550122", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  prompts: {} as Record<string, unknown>,
  ids: { cat: 0, prod: 0 },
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
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => h.prompts }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));

import { handleVoice } from "@/lib/ivr/flow";
import { readFileSync } from "node:fs";
import { getSettings } from "@/lib/settings";
import { parseQtyAsk } from "@/lib/qty-ask";
import { saveQtyAskAction, undoQtyAskAction } from "@/app/admin/(app)/phone/settings/qty-actions";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA922", ...body }, callSid: "CA922", from: "+18455550122" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const D = "2026-12-14";

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const { db, schema } = await import("@/lib/db");
  const [c] = await db.insert(schema.categories).values({ name: "Paddle Boats", ivrDigit: 5, sortOrder: 5, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Paddle Boat", priceCents: 5000, quantity: 3, active: true }).returning();
  h.ids = { cat: c.id, prod: p.id };
});
beforeEach(() => {
  h.session.data = {};
  delete process.env.VERCEL_ENV;
  h.prompts = {};
});
const form = (v: string) => {
  const f = new FormData();
  f.set(`qty_${h.ids.cat}`, v);
  return f;
};
const q = () => `p=${h.ids.prod}&d=${D}`;

describe("9C item 22: the quantity question", () => {
  it("default off: the item goes in as one, as today", async () => {
    expect((await getSettings()).phoneQtyAsk).toBe("");
    expect(redirect(await call("qty", {}, q()))).toBe(`add?p=${h.ids.prod}&d=${D}&q=1`);
  });
  it("set to 5: asks up to the 3 free (preview); live never asks while the line is a draft", async () => {
    await expect(saveQtyAskAction(form("5"))).rejects.toThrow(/Saved/);
    expect(parseQtyAsk((await getSettings()).phoneQtyAsk)).toEqual({ [String(h.ids.cat)]: 5 });
    expect(redirect(await call("qty", {}, q()))).toBe(`qty-ask?p=${h.ids.prod}&d=${D}&m=3`);
    const xml = await call("qty-ask", {}, `${q()}&m=3`);
    expect(said(xml).join(" ")).toContain("How many would you like? Please enter a number from 1 to 3.");
    expect(said(xml).join(" ")).not.toMatch(/n't|'re|'ll|'s /);
    process.env.VERCEL_ENV = "production";
    expect(redirect(await call("qty", {}, q()))).toBe(`add?p=${h.ids.prod}&d=${D}&q=1`);
  });
  it("once Abraham approves qty_ask, the live line asks too", async () => {
    h.prompts = { qty_ask: { approvedAt: new Date().toISOString() } };
    process.env.VERCEL_ENV = "production";
    expect(redirect(await call("qty", {}, q()))).toBe(`qty-ask?p=${h.ids.prod}&d=${D}&m=3`);
    expect(said(await call("qty-ask", {}, `${q()}&m=3`)).join(" ")).toContain("How many would you like? Please enter a number from 1 to 3.");
  });
  it("the caller's key: 2 adds two; 4 is not valid and asks again; star goes back to the list", async () => {
    expect(redirect(await call("qty-choice", { Digits: "2" }, `${q()}&m=3`))).toBe(`add?p=${h.ids.prod}&d=${D}&q=2`);
    const bad = await call("qty-choice", { Digits: "4" }, `${q()}&m=3`);
    expect(redirect(bad)).toBe(`qty-ask?p=${h.ids.prod}&d=${D}&m=3`);
    expect(redirect(await call("qty-choice", { Digits: "*" }, `${q()}&m=3`))).toBe(`category?c=${h.ids.cat}`);
  });
  it("more asked than are still free (someone booked meanwhile): asks again up to the free number; one free goes in as one", async () => {
    expect(redirect(await call("add", {}, `${q()}&q=5`))).toBe(`qty-ask?p=${h.ids.prod}&d=${D}&m=3`);
    const { db, schema } = await import("@/lib/db");
    const [one] = await db.insert(schema.products).values({ categoryId: h.ids.cat, name: "Pedal Boat", priceCents: 5000, quantity: 1, active: true }).returning();
    expect(redirect(await call("add", {}, `p=${one.id}&d=${D}&q=2`))).toBe(`add?p=${one.id}&d=${D}&q=1`);
  });
  it("a number outside 2 to 9 saves nothing; Undo goes back to off", async () => {
    await expect(saveQtyAskAction(form("1"))).rejects.toThrow(/from 2 to 9/);
    await expect(saveQtyAskAction(form("10"))).rejects.toThrow(/from 2 to 9/);
    await expect(undoQtyAskAction()).rejects.toThrow(/Undone/);
    expect((await getSettings()).phoneQtyAsk).toBe("");
    expect(redirect(await call("qty", {}, q()))).toBe(`add?p=${h.ids.prod}&d=${D}&q=1`);
  });
  it("Owner only", () => {
    const fns = readFileSync("src/app/admin/(app)/phone/settings/qty-actions.ts", "utf8").split("export async function ").slice(1);
    expect(fns).toHaveLength(4); // the quantity question and more categories (item 22)
    for (const f of fns) expect(f.slice(0, 120)).toContain("await requireOwner()");
  });
});
