import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * New plan 9C item 22 (Abraham, Dec 2, 2026): key 9 on the categories menu lists the active categories with no phone
 * key 1 to 7 (Phone settings, off by default). Both lines are drafts: the live line never offers key 9 until Abraham
 * approves them; preview does. In-memory database; simulated calls.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CA923", fromNumber: "+18455550123", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  prompts: {} as Record<string, unknown>,
  ids: { boats: 0, slides: 0, trains: 0 },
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
import { getSettings } from "@/lib/settings";
import { saveCatsMoreAction, undoCatsMoreAction } from "@/app/admin/(app)/phone/settings/qty-actions";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA923", ...body }, callSid: "CA923", from: "+18455550123" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const on = (v: boolean) => {
  const f = new FormData();
  if (v) f.set("phoneCatsMore", "on");
  return f;
};

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const { db, schema } = await import("@/lib/db");
  const add = async (name: string, ivrDigit: number | null, sortOrder: number) => {
    const [c] = await db.insert(schema.categories).values({ name, ivrDigit, sortOrder, active: true }).returning();
    await db.insert(schema.products).values({ categoryId: c.id, name: `${name} one`, priceCents: 5000, quantity: 2, active: true });
    return c.id;
  };
  h.ids.boats = await add("Paddle Boats", 3, 3);
  h.ids.slides = await add("Water Slides", null, 4);
  h.ids.trains = await add("Trackless Trains", 8, 5);
  const [empty] = await db.insert(schema.categories).values({ name: "Empty One", ivrDigit: null, sortOrder: 6, active: true }).returning();
  void empty;
});
beforeEach(() => {
  h.session.data = {};
  delete process.env.VERCEL_ENV;
  h.prompts = {};
});

describe("9C item 22: more categories on key 9", () => {
  it("default off: no key 9 line, and 9 is not valid", async () => {
    expect((await getSettings()).phoneCatsMore).toBe(false);
    expect(said(await call("cats"))).not.toContain("more categories");
    expect(redirect(await call("cats-choice", { Digits: "9" }))).toBe("cats");
  });
  it("on: preview offers key 9 and lists the categories without a key 1 to 7 (none with no items)", async () => {
    await expect(saveCatsMoreAction(on(true))).rejects.toThrow(/Saved/);
    expect(said(await call("cats"))).toContain("For more categories, press 9.");
    expect(redirect(await call("cats-choice", { Digits: "9" }))).toBe("cats-more");
    const list = said(await call("cats-more"));
    expect(list).toContain("For Water Slides, press 1. For Trackless Trains, press 2.");
    expect(list).not.toContain("Empty One");
    expect(list).not.toMatch(/n't|'re|'ll/);
    expect(redirect(await call("cats-more-choice", { Digits: "2" }))).toBe(`category?c=${h.ids.trains}`);
    expect(redirect(await call("cats-more-choice", { Digits: "3" }))).toBe("cats-more");
    expect(redirect(await call("cats-more-choice", { Digits: "*" }))).toBe("cats");
    expect(redirect(await call("cats-more-choice", { Digits: "0" }))).toBe("cart");
  });
  it("on, live line: the draft lines keep key 9 off", async () => {
    process.env.VERCEL_ENV = "production";
    expect(said(await call("cats"))).not.toContain("more categories");
    expect(redirect(await call("cats-choice", { Digits: "9" }))).toBe("cats");
  });
  it("once Abraham approves both lines, the live line offers key 9", async () => {
    h.prompts = { cats_more: { approvedAt: new Date().toISOString() }, cats_more_item: { approvedAt: new Date().toISOString() } };
    process.env.VERCEL_ENV = "production";
    expect(said(await call("cats"))).toContain("For more categories, press 9.");
    expect(redirect(await call("cats-choice", { Digits: "9" }))).toBe("cats-more");
  });
  it("Undo goes back to off", async () => {
    await expect(undoCatsMoreAction()).rejects.toThrow(/Undone/);
    expect((await getSettings()).phoneCatsMore).toBe(false);
  });
});
