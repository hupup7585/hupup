import { beforeAll, describe, expect, it, vi } from "vitest";

/* Hotline Deep Check A item 44 (Dec 1, 2026): on the date screens star did nothing for the whole date wait (it counted
   as one of the 4 date keys). Star now ends the entry at once and goes back one step; Twilio says which key ended the
   entry (FinishedOnKey), so star is told apart from no key. No wording changed. Simulated calls. */
const h = vi.hoisted(() => ({
  session: { callSid: "CA44", fromNumber: "+18455550144", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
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

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CA44", ...body }, callSid: "CA44", from: "+18455550144" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const gather = (xml: string) => xml.match(/<Gather [^>]*>/)?.[0] ?? "";

let pid = 0;
let cid = 0;
beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "jumping balloons", sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 2, active: true }).returning();
  pid = p.id;
  cid = c.id;
});

describe("Hotline A item 44: star on the date screen", () => {
  it("the date screen: 4 keys; star ends the entry at once (finishOnKey); the step always answers", async () => {
    const g = gather(await call("date", {}, `p=${pid}`));
    expect(g).toMatch(/numDigits="4"/);
    expect(g).toMatch(/finishOnKey="\*"/);
    expect(g).toMatch(/actionOnEmptyResult="true"/);
  });
  it("star (Twilio: ended on star, no digits): back one step at once, to the item's category", async () => {
    expect(redirect(await call("date-heard", { Digits: "", FinishedOnKey: "*" }, `p=${pid}`))).toBe(`category?c=${cid}`);
  });
  it("star after a digit or two: still back at once", async () => {
    expect(redirect(await call("date-heard", { Digits: "12", FinishedOnKey: "*" }, `p=${pid}`))).toBe(`category?c=${cid}`);
  });
  it("no key at all: the same no-key handling as before (not star)", async () => {
    const xml = await call("date-heard", { Digits: "", FinishedOnKey: "" }, `p=${pid}`);
    expect(redirect(xml)).not.toBe(`category?c=${cid}`);
  });
  it("a date typed in full still works; a pound typed after it is not part of the date", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-11T17:00:00Z"));
    try {
      const four = redirect(await call("date-heard", { Digits: "0120", FinishedOnKey: "" }, `p=${pid}`));
      const pound = redirect(await call("date-heard", { Digits: "120#", FinishedOnKey: "" }, `p=${pid}`));
      expect(four).not.toMatch(/^category|^date\?/);
      expect(pound).toBe(four);
    } finally {
      vi.useRealTimers();
    }
  });
});
