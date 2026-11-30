import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026, 14:58, V39-4 (decision 36, live since 4:10 PM): welcome back still said "one Only 6 laser
   guns and one Only 6 laser guns" for two sets left in the cart. Now it says decision 36's phrase, merged: "2 sets of 6
   laser guns" (one set: "one set of 6 laser guns"); other items keep the approved welcome-back words. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { handleCallStatus, handleVoice } from "@/lib/ivr/flow";
import { afterAll as pinAfterAll, beforeAll as pinBeforeAll } from "vitest";
// Deep check Nov 30 W (time bomb): the bookings below are dated in Dec 2026, so the clock is pinned (the real clock made
// them past days, or their holds and staff holds ended, from early to late December)
pinBeforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-29T17:00:00Z"));
});
pinAfterAll(() => vi.useRealTimers());

const said = (xml: string) => [...xml.matchAll(/<Say [^>]*>([^<]+)<\/Say>/g)].map((m) => m[1].replace(/&apos;/g, "'"));
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");
const DAY = "2026-12-29";
let p = 0;
let n = 0;

async function callFrom(from: string) {
  const sid = `CAwb${++n}`;
  await handleVoice({ action: "incoming", query: new URLSearchParams(), body: { CallSid: sid, From: from }, callSid: sid, from });
  const step = (action: string, body: Record<string, string> = {}, q = "") => handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, From: from, ...body }, callSid: sid, from });
  return { sid, step };
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Laser Tag", sortOrder: 2, active: true }).returning();
  const [x] = await db.insert(schema.products).values({ categoryId: c.id, name: "Only 6 laser guns", priceCents: 11000, quantity: 6, active: true }).returning();
  p = x.id;
});


describe("V39-4 welcome back with laser gun sets", () => {
  it("two sets of Only 6 laser guns left in the cart: '2 sets of 6 laser guns', never the item name twice", async () => {
    const from = "+18455550394";
    const a = await callFrom(from);
    await a.step("add", {}, `p=${p}&d=${DAY}&q=1`);
    await a.step("add", {}, `p=${p}&d=${DAY}&q=1`);
    await handleCallStatus(a.sid, "completed");
    const next = await callFrom(from);
    expect(redirect(await next.step("book"))).toBe("resume");
    const heard = said(await next.step("resume")).join(" ");
    expect(heard).toContain("2 sets of 6 laser guns");
    expect(heard).not.toMatch(/Only 6 laser guns/i);
  });
  it("one set: 'one set of 6 laser guns'", async () => {
    const from = "+18455550395";
    const a = await callFrom(from);
    await a.step("add", {}, `p=${p}&d=${DAY}&q=1`);
    await handleCallStatus(a.sid, "completed");
    const next = await callFrom(from);
    expect(redirect(await next.step("book"))).toBe("resume");
    expect(said(await next.step("resume")).join(" ")).toContain("one set of 6 laser guns");
  });
});
