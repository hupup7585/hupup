import { afterAll, describe, expect, it, vi } from "vitest";

/* WB-54 (deep check website, Dec 2, 2026): website promotions sign-ups saved without proof. leave (today), ask (Owner
   sends a keep-offers text once; YES proves), exclude (no promotions until they sign up again). Live site. */
const h = vi.hoisted(() => ({ texts: [] as { to: string; body: string; event?: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/sms", async (orig) => ({
  ...(await orig<typeof import("@/lib/sms")>()),
  sendMessage: async (m: { to: string; body: string; event?: string }) => (h.texts.push({ to: m.to, body: m.body, event: m.event }), { sent: true, ok: true, status: "sent" }),
}));

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { listUnproven, sendKeepOffersAsks, takeKeepOffersYes, unprovenBlocksPromo } from "@/lib/unproven-signups";

const envBefore = process.env.VERCEL_ENV;
process.env.VERCEL_ENV = "production"; // the live site: the code check is not on yet
afterAll(() => {
  if (envBefore === undefined) delete process.env.VERCEL_ENV;
  else process.env.VERCEL_ENV = envBefore;
});

const U = "+18455550541"; // unproven: a website box after Nov 30, no code
const P = "+18455550542"; // proven: signed up by code
async function signUp(phone: string, response: string) {
  const [c] = await db.insert(schema.customers).values({ phone, name: "T", marketingOptIn: true }).returning();
  await db.insert(schema.smsConsents).values({ customerId: c.id, phone, scope: "marketing", action: "opt_in", source: "web", method: "checkbox", wording: "x", response, pageUrl: "https://hupupattractions.com/", createdAt: new Date("2026-12-01T15:00:00Z") });
}

describe("WB-54: unproven website sign-ups", () => {
  it("lists only the unproven ones", async () => {
    await signUp(U, "checked");
    await signUp(P, "checked, verified by code");
    expect((await listUnproven()).map((r) => r.phone)).toEqual([U]);
  });
  it("(a) leave (default): promotions are not blocked on the live site (as today)", async () => {
    expect(await unprovenBlocksPromo(U)).toBe(false);
  });
  it("(c) exclude: the promotion check skips the unproven number only", async () => {
    await saveSetting("unprovenSignupMode" as never, "exclude" as never);
    expect(await unprovenBlocksPromo(U)).toBe(true);
    expect(await unprovenBlocksPromo(P)).toBe(false);
    expect(readFileSync("src/lib/sms.ts", "utf8")).toContain('unprovenBlocksPromo(to, input.exec)) return "no_marketing_consent"');
  });
  it("(b) ask: nothing without approved words; then once per number; YES within 7 days proves it", async () => {
    await saveSetting("unprovenSignupMode" as never, "ask" as never);
    expect((await sendKeepOffersAsks(null)).error).toMatch(/approved words/);
    expect(h.texts).toEqual([]);
    await saveSetting("unprovenAskText" as never, "Hup Up Attractions: Reply YES to keep our offers. Reply STOP to stop." as never);
    expect((await sendKeepOffersAsks(null)).sent).toBe(1);
    expect((await sendKeepOffersAsks(null)).sent).toBe(0); // once
    expect(h.texts.map((t) => t.to)).toEqual([U]);
    expect(await takeKeepOffersYes(P, null)).toBe(false); // never asked
    expect(await takeKeepOffersYes(U, null)).toBe(true);
    expect(await takeKeepOffersYes(U, null)).toBe(false); // once
    expect(await listUnproven()).toEqual([]); // proven by the phone's own YES
    await saveSetting("unprovenSignupMode" as never, "exclude" as never);
    expect(await unprovenBlocksPromo(U)).toBe(false);
    await saveSetting("unprovenSignupMode" as never, "leave" as never);
  });
});
