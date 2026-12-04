import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * New plan 9C item 26 (Abraham, Dec 2, 2026): the most streets read after a keypad street search (Phone settings).
 * Setup from nov24-street-step. The street step (Abraham, Nov 24, 2026, final): after the house number, unit and zip, "To search for the street name by
 * voice, press 1. To search it with your keypad, press 2." The search uses the street list of the zip entered.
 * In-memory database; the map lookup is a stand-in.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CA926", fromNumber: "+18455550199", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
  quote: { ok: true, zone: "Local", feeCents: 1000, kind: "local" } as Record<string, unknown>,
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
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => h.quote }));

import { handleVoice } from "@/lib/ivr/flow";
import { readFileSync } from "node:fs";
import { getSettings } from "@/lib/settings";
import { saveStreetMatchesAction, undoStreetMatchesAction } from "@/app/admin/(app)/phone/settings/street-actions";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA926", ...body }, callSid: "CA926", from: "+18455550199" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

beforeAll(async () => {
  await (await import("@/lib/settings")).saveSetting("streetSearchP20" as never, false as never); // P20 (Dec 3, 2026): these tests cover the lines before it
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const { db, schema } = await import("@/lib/db");
  const { reserveItem } = await import("@/lib/orders");
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Soft Hop", priceCents: 6500, quantity: 3, active: true }).returning();
  const r = await reserveItem({ orderId: null, productId: p.id, qty: 1, eventDate: "2026-12-07", channel: "PHONE", status: "HOLD" });
  if (r.ok) h.session.orderId = r.orderId;
  // Highland Mills (10930): the street list of that zip comes from the directory
  const row = (street: string) => ({ lastName: "Test", house: "1", street, town: "Highland Mills", zip: "10930" });
  await db.insert(schema.directoryEntries).values([row("SMITH CLOVE RD"), row("SMITH ST"), row("SMITHFIELD CT"), row("OAKWOOD TER"), row("PINE HILL RD"), row("PINE HILL RD")]);
});
beforeEach(() => {
  h.session.data = { name: "Sara Klein", house: "12", unit: "3", zip: "10930" };
  h.quote = { ok: true, zone: "Local", feeCents: 1000, kind: "local" };
  delete process.env.VERCEL_ENV;
});

const form = (v: string) => {
  const f = new FormData();
  f.set("phoneStreetMatchesMax", v);
  return f;
};
const SMIT = "77776444" + "8"; // s m i t

describe("9C item 26: the most streets read", () => {
  it("default is today's: up to 9 (all three here)", async () => {
    expect((await getSettings()).phoneStreetMatchesMax).toBe("9");
    expect(redirect(await call("addr-street-typed", { Digits: SMIT }))).toBe("addr-street-pick");
    expect(said(await call("addr-street-pick"))).toEqual(["For Smith Clove Road, press 1.", "For Smith Street, press 2.", "For Smithfield Court, press 3.", "To go back, press star."]);
  });
  it("set to 2: only the first two are read; Undo goes back to 9", async () => {
    await expect(saveStreetMatchesAction(form("2"))).rejects.toThrow(/Saved/);
    expect(redirect(await call("addr-street-typed", { Digits: SMIT }))).toBe("addr-street-pick");
    expect(said(await call("addr-street-pick"))).toEqual(["For Smith Clove Road, press 1.", "For Smith Street, press 2.", "To go back, press star."]);
    await expect(undoStreetMatchesAction()).rejects.toThrow(/Undone/);
    expect((await getSettings()).phoneStreetMatchesMax).toBe("9");
  });
  it("a number outside 1 to 9 saves nothing", async () => {
    await expect(saveStreetMatchesAction(form("10"))).rejects.toThrow(/from 1 to 9/);
    await expect(saveStreetMatchesAction(form("0"))).rejects.toThrow(/from 1 to 9/);
    expect((await getSettings()).phoneStreetMatchesMax).toBe("9");
  });
  it("Owner only", () => {
    const src = readFileSync("src/app/admin/(app)/phone/settings/street-actions.ts", "utf8");
    const fns = src.split("export async function ").slice(1);
    expect(fns).toHaveLength(6); // the most streets read, the zip menu (item 26), star on house and unit (Hotline 44)
    for (const f of fns) expect(f.slice(0, 120)).toContain("await requireOwner(");
  });
  it("Hotline item 26: letters compared (default 4); 6 on the live line (the intro line not played) finds only Smithfield; preview (the intro says four) keeps 4", async () => {
    const SMITHF = "77776444844333"; // s m i t h f
    expect((await getSettings()).phoneStreetLetters).toBe("4");
    process.env.VERCEL_ENV = "production";
    // 4 letters: s m i t, three streets; the pick list is still a draft on live, so the letters typed are used as before
    expect(redirect(await call("addr-street-typed", { Digits: SMITHF }))).toBe("addr-street-rb?m=k");
    expect(h.session.data.heard).not.toBe("Smithfield Court");
    delete process.env.VERCEL_ENV;
    const f = form("9");
    f.set("phoneStreetLetters", "6");
    await expect(saveStreetMatchesAction(f)).rejects.toThrow(/Saved/);
    process.env.VERCEL_ENV = "production";
    expect(redirect(await call("addr-street-typed", { Digits: SMITHF }))).toBe("addr-street-rb?m=k");
    expect(h.session.data.heard).toBe("Smithfield Court");
    delete process.env.VERCEL_ENV;
    expect(redirect(await call("addr-street-typed", { Digits: SMITHF }))).toBe("addr-street-pick"); // preview: "the first four letters"
    f.set("phoneStreetLetters", "9");
    await expect(saveStreetMatchesAction(f)).rejects.toThrow(/from 2 to 8/);
  });
});
