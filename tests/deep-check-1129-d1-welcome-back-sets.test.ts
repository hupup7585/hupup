import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 D1 (decision 36, approved): welcome back reads a guns-only laser item with its count as the cart
   and the readbacks do: "2 sets of 6 laser guns", "one set of 4 laser guns" (it said "2 6 Laser Guns"). Other items
   unchanged ("one Castle"); the same item in two cart lines is said once with its total. Whole simulated calls: a call leaves the cart, the next call hears welcome back. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleCallStatus, handleVoice } from "@/lib/ivr/flow";
import { afterAll as pinAfterAll, beforeAll as pinBeforeAll } from "vitest";
// Deep check Nov 30 W (time bomb): the bookings below are dated in Dec 2026, so the clock is pinned (the real clock made
// them past days, or their holds and staff holds ended, from early to late December)
pinBeforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-29T17:00:00Z"));
});
pinAfterAll(() => vi.useRealTimers());

const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'")).join(" ");
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const DAY = "2026-12-29";
let n = 0;
const ids: Record<string, number> = {};

async function callFrom(from: string) {
  const sid = `CAd1${++n}`;
  await handleVoice({ action: "incoming", query: new URLSearchParams(), body: { CallSid: sid, From: from }, callSid: sid, from });
  const step = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, From: from, ...body }, callSid: sid, from });
  return { sid, step };
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [laser] = await db.insert(schema.categories).values({ name: "Laser Tag and Inflatable Mazes", sortOrder: 2, active: true }).returning();
  const [bounce] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 1, active: true }).returning();
  for (const [name, cat] of [["6 Laser Guns", laser.id], ["4 Laser Guns", laser.id], ["Castle", bounce.id]] as const) {
    ids[name] = (await db.insert(schema.products).values({ categoryId: cat, name, priceCents: 10000, quantity: 5, active: true }).returning())[0].id;
  }
});

describe("D1: welcome back with laser gun sets", () => {
  it("2 x 6 Laser Guns and 1 x 4 Laser Guns and a Castle: the set words", async () => {
    const from = "+18455550411";
    const a = await callFrom(from);
    await a.step("add", {}, `p=${ids["6 Laser Guns"]}&d=${DAY}&q=2`);
    await a.step("add", {}, `p=${ids["4 Laser Guns"]}&d=${DAY}&q=1`);
    await a.step("add", {}, `p=${ids["Castle"]}&d=${DAY}&q=1`);
    await handleCallStatus(a.sid, "completed");
    const next = await callFrom(from);
    expect(redirect(await next.step("book"))).toBe("resume");
    const xml = await next.step("resume");
    const text = said(xml);
    expect(text).toMatch(/^Welcome back!/);
    expect(text).toContain("2 sets of 6 laser guns");
    expect(text).toContain("one set of 4 laser guns");
    expect(text).toContain("one Castle");
    expect(text).not.toMatch(/2 6 Laser Guns/i);
  });
});
