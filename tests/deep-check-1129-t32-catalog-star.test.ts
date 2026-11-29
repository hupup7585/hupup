import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 05:58 (03:00 list T32): the catalog reached by bookings-menu key 8: star ("To go back, press
   star") goes back to the bookings menu; from the main menu it still goes to the main menu; a wrong key keeps the way back. */
const h = vi.hoisted(() => ({
  session: { callSid: "CAt32", fromNumber: "+18455550632", orderId: null as number | null, data: {} as Record<string, unknown>, status: "in_progress", outcome: "browsing", startedAt: new Date() },
}));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", () => ({
  ensureSession: async () => h.session,
  getSession: async () => h.session,
  updateSession: async (_s: string, patch: Record<string, unknown> & { data?: Record<string, unknown> }, cur?: Record<string, unknown>) => {
    const { data, ...rest } = patch;
    Object.assign(h.session, rest);
    if (data) h.session.data = { ...h.session.data, ...data };
    if (cur && cur !== h.session) Object.assign(cur, h.session);
  },
}));
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));

import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";

const PINNED = process.env.HUP_CALENDAR_NOW;
afterAll(() => void (process.env.HUP_CALENDAR_NOW = PINNED));
const call = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAt32", ...body }, callSid: "CAt32", from: "+18455550632" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const status = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].status;

// A Monday (no Shabbes or Yom Tov involved): 3:45 PM is past the 3:30 PM cut-off, 10:00 AM is before it
const LATE = "2027-01-11T20:45:00.000Z";
const EARLY = "2027-01-11T15:00:00.000Z";
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date(LATE));

describe("T32: star from the catalog", () => {
  it("bookings key 8 then star: the bookings menu", async () => {
    expect(redirect(await call("book-choice", { Digits: "8" }))).toBe("catalog?f=book");
    const menu = await call("catalog", {}, "f=book");
    expect(menu).toContain("catalog-choice?f=book");
    expect(redirect(await call("catalog-choice", { Digits: "*" }, "f=book"))).toBe("book");
    expect(redirect(await call("catalog-choice", { Digits: "5" }, "f=book"))).toBe("catalog?f=book");
  });
  it("main menu key 8 then star: the main menu", async () => {
    expect(redirect(await call("menu-choice", { Digits: "8" }))).toBe("catalog"); // deep check 14:58 V21: clears the bookings-menu mark
    expect(redirect(await call("catalog-choice", { Digits: "*" }))).toBe("menu");
  });
});
