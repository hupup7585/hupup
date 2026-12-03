import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * New plan 9C item 22 (Abraham, Dec 2, 2026): key 9 on the categories menu lists the active categories with no phone
 * key 1 to 7 (Phone settings, off by default). Both lines are drafts: the live line never offers key 9 until Abraham
 * approves them; preview does. In-memory database; simulated calls.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAph12", fromNumber: "+18455551212", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAph12", ...body }, callSid: "CAph12", from: "+18455551212" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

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
import { saveSetting } from "@/lib/settings";

/* PH-12 (Dec 2, 2026): the more-categories key (9 today, or 8) and "To add another, press 1." per category. */
const approve = (...k: string[]) => k.forEach((x) => (h.prompts[x] = { text: null, approvedAt: new Date() }));
beforeEach(async () => {
  h.session.data = {};
  h.session.orderId = null;
  h.prompts = {};
  process.env.VERCEL_ENV = "production";
  await saveSetting("phoneCatsMore" as never, true as never);
  await saveSetting("phoneCatsMoreKey" as never, "9" as never);
  await saveSetting("phoneAddAnotherCats" as never, "" as never);
});

describe("PH-12: more categories key", () => {
  it("9 (today): once approved, key 9 opens them; key 8 is not valid", async () => {
    approve("cats_more", "cats_more_item");
    expect(said(await call("cats"))).toContain("For more categories, press 9.");
    expect(redirect(await call("cats-choice", { Digits: "9" }))).toBe("cats-more");
    expect(said(await call("cats-choice", { Digits: "8" }))).toContain("not a valid");
  });
  it("8: waits for its own line; once approved, key 8 opens them and 9 does not", async () => {
    await saveSetting("phoneCatsMoreKey" as never, "8" as never);
    approve("cats_more", "cats_more_item");
    expect(said(await call("cats"))).not.toContain("For more categories");
    approve("cats_more_8");
    expect(said(await call("cats"))).toContain("For more categories, press 8.");
    expect(redirect(await call("cats-choice", { Digits: "8" }))).toBe("cats-more");
    expect(said(await call("cats-choice", { Digits: "9" }))).toContain("not a valid");
  });
});

describe("PH-12 (c): add another per category", () => {
  let day = 0;
  const added = async (cat: number) => {
    const { db, schema } = await import("@/lib/db");
    const { eq } = await import("drizzle-orm");
    const [p] = await db.select().from(schema.products).where(eq(schema.products.categoryId, cat));
    const d = `2027-04-${10 + day++}`; // a new date each time, so one call never fills the next call's date
    await call("add", {}, `p=${p.id}&d=${d}&q=1`);
    return { p, d, xml: await call("added-second", {}, `p=${p.id}&d=${d}`) };
  };
  it("not listed (today): no offer", async () => {
    const { xml } = await added(h.ids.slides);
    expect(said(xml)).not.toContain("To add another, press 1.");
  });
  it("listed: the approved add-another line while one is free; 1 adds one more", async () => {
    await saveSetting("phoneAddAnotherCats" as never, String(h.ids.slides) as never);
    const { p, d, xml } = await added(h.ids.slides);
    expect(said(xml)).toContain("To add another, press 1.");
    expect(xml).toContain(`second-choice?p=${p.id}&amp;d=${d}`);
    expect(redirect(await call("second-choice", { Digits: "1" }, `p=${p.id}&d=${d}`))).toBe(`add?p=${p.id}&d=${d}&q=1`);
  });
});
