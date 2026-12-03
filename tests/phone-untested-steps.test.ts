import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Long list B (Dec 3, 2026): the six phone steps that no test named (idle-key, catalog-text, receipt-email,
 * soldout-choice, packs-choice, voicemail-done), each key path in a simulated call. In-memory database.
 */
const h = vi.hoisted(() => ({
  session: { callSid: "CAuts", fromNumber: "+18455550780", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", async (orig) => ({
  ...(await orig<typeof import("@/lib/ivr/session")>()),
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }) => Object.assign(h.session, { ...patch, data: { ...h.session.data, ...(patch.data ?? {}) } }),
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAuts", ...body }, callSid: "CAuts", from: "+18455550780" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1]).join(" ");
let cat = 0;
let prod = 0;
const D = "2026-12-14";

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Paddle Boats", ivrDigit: 5, sortOrder: 5, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Paddle Boat", priceCents: 5000, quantity: 2, active: true }).returning();
  cat = c.id;
  prod = p.id;
});

describe("phone steps with no test before", () => {
  it("idle-key: a key after the disconnect check goes back to the step it came from", async () => {
    expect(redirect(await call("idle-key", { Digits: "1" }, "to=cats"))).toMatch(/^cats/);
  });
  it("catalog-text: the which-number question for the catalog", async () => {
    expect(redirect(await call("catalog-text"))).toBe("tx-which?p=cat");
  });
  it("receipt-email: only once paid; an unpaid or unknown order goes on to the promo question", async () => {
    expect(redirect(await call("receipt-email", {}, "o=999999"))).toBe("promo-consent");
    expect(redirect(await call("receipt-email"))).toBe("promo-consent");
  });
  it("soldout-choice: 9 and 0 the cart, star the category, 1 with no order the date, 2 the category, other keys not valid", async () => {
    const q = `p=${prod}`;
    expect(redirect(await call("soldout-choice", { Digits: "9" }, q))).toBe("cart");
    expect(redirect(await call("soldout-choice", { Digits: "0" }, q))).toBe("cart");
    expect(redirect(await call("soldout-choice", { Digits: "*" }, q))).toBe(`category?c=${cat}`);
    expect(redirect(await call("soldout-choice", { Digits: "1" }, q))).toBe(`date?p=${prod}`);
    expect(redirect(await call("soldout-choice", { Digits: "2" }, q))).toBe(`category?c=${cat}`);
    h.session.data = { day: D };
    const bad = await call("soldout-choice", { Digits: "#" }, q);
    expect(said(bad)).toContain("not a valid");
    expect(redirect(bad)).toBe(`qty?p=${prod}&d=${D}`);
    expect(redirect(await call("soldout-choice", { Digits: "*" }))).toBe("book");
    expect(redirect(await call("soldout-choice", {}))).toBe("menu");
  });
  it("packs-choice: pound, star and no key go back to the added menu; 0 the cart; a pack that is not there is not valid", async () => {
    for (const k of ["#", "*", ""]) expect(redirect(await call("packs-choice", k ? { Digits: k } : {}, `d=${D}`))).toBe("added-menu?n=1");
    expect(redirect(await call("packs-choice", { Digits: "0" }, `d=${D}`))).toBe("cart");
    const bad = await call("packs-choice", { Digits: "7" }, `d=${D}`);
    expect(redirect(bad)).toBe(`packs?d=${D}`);
  });
  it("voicemail-done: hangs up", async () => {
    expect(await call("voicemail-done")).toContain("<Hangup/>");
  });
});
