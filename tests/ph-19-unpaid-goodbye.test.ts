import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* PH-19 (Dec 2, 2026): the goodbye when a payment ends without paying. Default: today (Hotline A item 1).
   */
const h = vi.hoisted(() => ({
  session: { callSid: "CA925", fromNumber: "+18455550925", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "carted", startedAt: new Date() },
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
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Local", feeCents: 3000 }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";
import { getSettings } from "@/lib/settings";
import { reserveItem } from "@/lib/orders";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA925", ...body }, callSid: "CA925", from: "+18455550925" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" | ");
let order = 0;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle Bouncer", priceCents: 12000, quantity: 5, active: true }).returning();
  const r = await reserveItem({ orderId: null, productId: p.id, qty: 1, eventDate: "2027-01-12", channel: "PHONE", status: "HOLD", callSid: "CA925" });
  if (!r.ok) throw new Error("no hold");
  order = r.orderId;
});
beforeEach(async () => {
  h.session.orderId = order;
  h.session.data = { placedOrderId: order };
  await saveSetting("unpaidExitGoodbye" as never, "thanks_bye" as never);
});

describe("PH-19: payment ends without paying", () => {
  it("default thanks_bye (today): thank you, then bye for now, then the call ends", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).unpaidExitGoodbye).toBe("thanks_bye");
    const x = await call("goodbye");
    expect(said(x)).toMatch(/^Thank you for calling Hup Up Attractions.*Bye for now!/);
    expect(x).toContain("<Hangup/>");
  });
  it("silent: no line, the call ends", async () => {
    await saveSetting("unpaidExitGoodbye" as never, "silent" as never);
    const x = await call("goodbye");
    expect(said(x)).toBe("");
    expect(x).toContain("<Hangup/>");
  });
  it("disconnect: the approved paid goodbye line", async () => {
    await saveSetting("unpaidExitGoodbye" as never, "disconnect" as never);
    expect(said(await call("goodbye"))).toContain("We look forward to serving you again.");
  });
  it("offer_link: the approved payment link steps once, then today's goodbye", async () => {
    await saveSetting("unpaidExitGoodbye" as never, "offer_link" as never);
    expect(redirect(await call("goodbye"))).toBe(`tx-which?p=pay&o=${order}`);
    expect(h.session.data.unpaidLinkOffered).toBe(true);
    expect(said(await call("goodbye"))).toMatch(/^Thank you for calling Hup Up Attractions/);
  });
  it("each exit path reaches the goodbye step: no order, star out of the link, Sola's six failures keep their own line", async () => {
    const src = (await import("node:fs")).readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(src.match(/if \(!o\) return back\(vr, "goodbye"\);/g)?.length).toBeGreaterThanOrEqual(3);
    expect(src).toContain('sp(vr, ctx, "phonepay_failed", undefined, { draftOk: true });');
  });
});
