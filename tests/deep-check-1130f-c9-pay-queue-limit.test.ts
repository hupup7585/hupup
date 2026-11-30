import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 15:00 C9: the card-payment hold queue had no time limit; if the Sola call's status callback was lost
   the caller heard music forever. After 5 minutes the caller now leaves the queue (its action, phonepay-done, checks
   Sola for a charge). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { handleVoice } from "@/lib/ivr/flow";

const call = (sid: string, action: string, body: Record<string, string> = {}, q: Record<string, string> = {}) =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: sid, ...body }, callSid: sid, from: "+18455550635" });

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});

describe("C9: the card-payment queue has a time limit", () => {
  it("music while waiting; after 5 minutes the caller leaves the queue", async () => {
    await call("CAc9", "incoming");
    const [a] = await db.insert(schema.phonepayAttempts).values({ callSid: "CAc9", amountCents: 15000, startedAt: new Date(), tryNumber: 1, holdStartedAt: new Date(), holdDoneAt: new Date() } as never).returning();
    const early = await call("CAc9", "music", { QueueTime: "40" }, { place: "pay", a: String(a.id) });
    expect(early).not.toContain("<Leave");
    const late = await call("CAc9", "music", { QueueTime: "301" }, { place: "pay", a: String(a.id) });
    expect(late).toContain("<Leave");
  });
});
