import { beforeAll, describe, expect, it, vi } from "vitest";

/* P13 (Abraham, Dec 3, 2026, 9:23 PM ET, his exact words): the ocean balls set taken a moment before the caller
   confirms it (simulated race): "Sorry, that item is not available on that day. To hear the closest packs, press 1."
   Press 1 = the ocean balls menu with the sizes still free; no size left = the booking goes on without ocean balls. */
const h = vi.hoisted(() => ({
  fail: false,
  onFail: null as null | (() => Promise<void>),
  session: { callSid: "CAp13", fromNumber: "+18455550113", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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
vi.mock("@/lib/orders", async (orig) => {
  const o = await orig<typeof import("@/lib/orders")>();
  return { ...o, reserveItem: async (a: Parameters<typeof o.reserveItem>[0]) => {
    if (!h.fail) return o.reserveItem(a);
    h.fail = false;
    await h.onFail?.(); // the other caller took it (and here: every other size too)
    return { ok: false, reason: "unavailable" } as never;
  } };
});
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { PROMPTS } from "@/lib/ivr/prompts";
import { SETTING_DEFAULTS } from "@/lib/settings";
const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAp13", ...body }, callSid: "CAp13", from: "+18455550113" });
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const DAY = "2026-12-16";
const LINE = "Sorry, that item is not available on that day. To hear the closest packs, press 1.";
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [b] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const balloon = (await db.insert(schema.products).values({ categoryId: b.id, name: "Soft Hop", priceCents: 10000, quantity: 5, active: true }).returning())[0].id;
  await call("add", {}, `p=${balloon}&d=${DAY}&q=1`);
});

describe("P13: ocean balls taken a moment before confirming", () => {
  it("the exact approved line, approved (computer voice until recorded); on by default", () => {
    expect(PROMPTS.ocean_taken.text).toBe(LINE);
    expect((PROMPTS.ocean_taken as { pending?: boolean }).pending).toBeUndefined();
    expect((SETTING_DEFAULTS as Record<string, unknown>).oceanTakenLineOn).toBe(true);
  });
  it("the race: the line plays (never 'something went wrong'); press 1 lists the sizes still free", async () => {
    h.fail = true;
    const x = await call("ocean-choice", { Digits: "1" }, `d=${DAY}`);
    expect(said(x)).not.toMatch(/went wrong/i);
    expect(redirect(x)).toBe(`ocean-taken?d=${DAY}`);
    const line = await call("ocean-taken", {}, `d=${DAY}`);
    expect(said(line)).toBe(LINE);
    expect(said(line)).not.toMatch(/press 2/);
    expect(redirect(await call("ocean-taken-choice", { Digits: "1" }, `d=${DAY}`))).toBe(`ocean?d=${DAY}`);
    const menu = said(await call("ocean", {}, `d=${DAY}`));
    expect(menu).toMatch(/To add 200 balls for/);
  });
  it("no key: on with the booking without ocean balls; a wrong key: not valid, the line again", async () => {
    expect(redirect(await call("ocean-taken-choice", {}, `d=${DAY}`))).toBe("added-menu?n=1");
    const w = await call("ocean-taken-choice", { Digits: "5" }, `d=${DAY}`);
    expect(said(w)).toMatch(/not a valid selection/);
    expect(redirect(w)).toBe(`ocean-taken?d=${DAY}`);
  });
  it("no size left: the offer is skipped and the booking goes on without ocean balls", async () => {
    const cat = await db.select().from(schema.categories).where(eq(schema.categories.name, "Ocean balls"));
    const ids = (await db.select().from(schema.products).where(inArray(schema.products.categoryId, cat.map((c) => c.id)))).map((p) => p.id);
    expect(ids.length).toBeGreaterThan(0);
    h.onFail = async () => void (await db.update(schema.products).set({ active: false }).where(inArray(schema.products.id, ids)));
    h.fail = true;
    const x = await call("ocean-choice", { Digits: "1" }, `d=${DAY}`);
    expect(said(x)).not.toMatch(/went wrong/i);
    expect(said(x)).toContain("someone just grabbed the last"); // phone audit (Dec 4, 2026): never silence
    expect(redirect(x)).toBe("added-menu?n=1");
  });
});
