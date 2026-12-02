import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A item 47 (Dec 1, 2026): the jumping balloon list only knew its 12 recorded balloons, so a balloon
   added in Admin could never be booked by phone. Option (a): the 12 recorded keys never move; Admin-added balloons take
   keys 13 and on, in the Admin order. Their line ("For the {item}, press {key}.") waits for Abraham's words: on preview
   it plays and works, on the live line nothing changes until he approves. Simulated calls. */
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

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { BALLOON_MENU } from "@/lib/ivr/balloon-menu";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA47", ...body }, callSid: "CA47", from: "+18455550147" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]).join(" ");

let c = 0;
let splash = 0;
let soft = 0;
const env = process.env.VERCEL_ENV;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "jumping balloons", sortOrder: 1, active: true }).returning();
  c = cat.id;
  let i = 0;
  for (const b of BALLOON_MENU) {
    const [p] = await db.insert(schema.products).values({ categoryId: c, name: b.name, priceCents: 20000, quantity: 1, sortOrder: ++i, active: true }).returning();
    if (b.key === "1") soft = p.id;
  }
  const [x] = await db.insert(schema.products).values({ categoryId: c, name: "Splash Castle", priceCents: 25000, quantity: 1, sortOrder: ++i, active: true }).returning();
  splash = x.id;
  await db.insert(schema.products).values({ categoryId: c, name: "Tiny Tots", priceCents: 15000, quantity: 1, sortOrder: ++i, active: true });
});
afterEach(() => {
  if (env === undefined) delete process.env.VERCEL_ENV;
  else process.env.VERCEL_ENV = env;
});

describe("Hotline A item 47: balloons added in Admin", () => {
  it("preview: the 12 recorded keys as before, then the Admin-added balloons as keys 13 and 14", async () => {
    process.env.VERCEL_ENV = "preview";
    const text = said(await call("balloons", {}, `c=${c}`));
    expect(text).toContain("For the Splash Castle, press 13.");
    expect(text).toContain("For the Tiny Tots, press 14.");
  });
  it("preview: 1 then 3 books the Splash Castle (straight to its date: it has no item number for box 154)", async () => {
    process.env.VERCEL_ENV = "preview";
    expect(redirect(await call("balloon-key2", { Digits: "3" }, `c=${c}`))).toBe(`balloon-pick?c=${c}&k=13`);
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=13`))).toBe(`date?p=${splash}`);
    // the recorded keys never move: 1 alone is still the Soft Hop
    expect(redirect(await call("balloon-pick", {}, `c=${c}&k=1`))).toBe(`balloon?p=${soft}`);
  });
  it("live line (Hotline item 47, Abraham, Dec 2, 2026): an added balloon is read by the hotline voice and 13 books it", async () => {
    process.env.VERCEL_ENV = "production";
    const text = said(await call("balloons", {}, `c=${c}`));
    expect(text).toContain("For the Splash Castle, press 13.");
    const xml = await call("balloon-pick", {}, `c=${c}&k=13`);
    expect(redirect(xml)).toMatch(/^date\?p=\d+$/);
  });
});
