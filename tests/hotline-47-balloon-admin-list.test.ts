import { beforeAll, describe, expect, it, vi } from "vitest";

/* Hotline item 47 (Abraham, Dec 2, 2026): the balloon list on the phone is read from Admin: balloons added, removed,
   reordered or switched off (Catalog and Phone settings) are read on the phone. Today's order and recorded lines stay
   for the 12; a balloon with no recording is said by the hotline voice. Simulated calls. */
const h = vi.hoisted(() => ({
  session: { callSid: "CA47", fromNumber: "+18455550147", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { BALLOON_MENU } from "@/lib/ivr/balloon-menu";
import { eq } from "drizzle-orm";
import { saveBalloonListAction } from "@/app/admin/(app)/phone/settings/balloon-actions";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA47", ...body }, callSid: "CA47", from: "+18455550147" });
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
  // two balloons added in Catalog (no recordings)
  for (const name of ["Splash Castle", "Tiny Tots"]) {
    const [p] = await db.insert(schema.products).values({ categoryId: c, name, priceCents: 15000, quantity: 1, sortOrder: ++i, active: true }).returning();
    ids[name] = p.id;
  }
});
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]).join(" ");
const plays = (xml: string) => [...xml.matchAll(/<Play>([^<]+)<\/Play>/g)].length;

describe("Hotline item 47: the balloon list from Admin", () => {
  it("default is today's on the live line: the 12 as recorded (keys 1 to 12), then the added ones by the hotline voice (13, 14)", async () => {
    process.env.VERCEL_ENV = "production";
    const xml = await call("balloons", {}, `c=${c}`);
    expect(said(xml)).toContain("For the Splash Castle, press 13.");
    expect(said(xml)).toContain("For the Tiny Tots, press 14.");
    expect(said(xml).indexOf("Splash Castle")).toBeLessThan(said(xml).indexOf("Tiny Tots"));
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=1`))).toBe(`balloon?p=${ids["7201"]}`);
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=12`))).toBe(`balloon?p=${ids["7212"]}`);
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=14`))).toBe(`date?p=${ids["Tiny Tots"]}`);
    delete process.env.VERCEL_ENV;
  });
  it("reordered in Admin: an added balloon at key 2, Soft Hop off; the keys follow, recorded keys still play their recordings", async () => {
    const order = ["7202", `p${ids["Tiny Tots"]}`, ...NUMS.filter((n) => n !== "7202"), `p${ids["Splash Castle"]}`];
    await expect(saveBalloonListAction(listForm(order, ["7201"]))).rejects.toThrow(/Saved/);
    const xml = await call("balloons", {}, `c=${c}`);
    expect(said(xml)).toContain("For the Tiny Tots, press 2.");
    expect(said(xml)).not.toMatch(/Soft/);
    // Soft Hop (now key 3) is off: not a choice; Sunlight Spot is key 1; Tiny Tots key 2
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=1`))).toBe(`balloon?p=${ids["7202"]}`);
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=2`))).toBe(`date?p=${ids["Tiny Tots"]}`);
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=3`))).toBe(`balloons?c=${c}`);
    // Bounce Blast moved to key 13: past the recorded "press 12.", said by the hotline voice
    expect(said(xml)).toContain("For the Bounce Blast, press 13.");
    expect(plays(xml)).toBeGreaterThan(0);
  });
  it("removed in Catalog: not read and not a choice; the keys after it stay", async () => {
    await db.update(schema.products).set({ active: false }).where(eq(schema.products.id, ids["Tiny Tots"]));
    const xml = await call("balloons", {}, `c=${c}`);
    expect(said(xml)).not.toContain("Tiny Tots");
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=2`))).toBe(`balloons?c=${c}`);
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=1`))).toBe(`balloon?p=${ids["7202"]}`);
  });
});
