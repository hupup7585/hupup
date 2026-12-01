import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 2026 21:00 E16 (phone pay, C9 side effect): after 5 minutes in the card queue the caller is let
   out (C9). The Sola line had never joined, so no card was typed, but phonepay-done found no charge and went to
   "did not go through" (phonepay-retry): a try used and "declined" recorded. Now it goes to the card-payment-not-
   confirmed step (a second look in Sola first), no try used. */
const h = vi.hoisted(() => ({ checks: 0 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));
vi.mock("@/lib/sola-phonepay", async (orig) => ({ ...(await orig<typeof import("@/lib/sola-phonepay")>()), checkPhonePayTry: async () => (h.checks++, { result: "none" }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";

const call = (sid: string, action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550636" });
const redirect = (xml: string) => xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)?.[1].replace(/^.*\/api\/voice\//, "").replace(/&amp;/g, "&");

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});

async function setup(sid: string, bridged: boolean) {
  await call(sid, "incoming");
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", callSid: sid, eventDate: "2027-03-10", pickupDate: "2027-03-11", subtotalCents: 14000, totalCents: 15000, holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
  const [a] = await db.insert(schema.phonepayAttempts).values({ callSid: sid, orderId: o.id, amountCents: 15000, startedAt: new Date(), tryNumber: 1, holdStartedAt: new Date(), holdDoneAt: new Date(), bridgedAt: bridged ? new Date() : null } as never).returning();
  return { o: o.id, a: a.id };
}

describe("E16 let out of the card queue with no Sola line", () => {
  it("never joined: Sola looked at once (a lost join is still found); nothing: not counted as a try, back to the retry line (Abraham, Dec 1, 2026)", async () => {
    const { o, a } = await setup("CAe16a", false);
    const r = await call("CAe16a", "phonepay-done", { QueueResult: "leave" }, { o: String(o), a: String(a) });
    expect(redirect(r)).toBe(`phonepay-retry?o=${o}&n=0&nc=1`);
    expect(h.checks).toBe(1);
  });
  it("joined (the caller typed a card) and left: checked as before", async () => {
    const { o, a } = await setup("CAe16b", true);
    const before = h.checks;
    const r = await call("CAe16b", "phonepay-done", { QueueResult: "leave" }, { o: String(o), a: String(a) });
    expect(redirect(r)).toMatch(/^phonepay-retry/);
    expect(h.checks).toBe(before + 1);
  });
});
