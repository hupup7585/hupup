import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Payments open question PA-05 (Dec 2, 2026): two tries of the same amount on the music path cannot be told apart in
 * Sola (both show our hotline number). Admin selector phonePaySameAmountRoute: "today" (default), "musicOnce",
 * "directOpen". Option (c), match by order number, is item 5 (phonePayMatchByOrder).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

const { db, schema } = await import("@/lib/db");
const { sameAmountGoesDirect } = await import("@/lib/ivr/flow");
const { SETTING_DEFAULTS } = await import("@/lib/settings");

let orderId = 0;
const attempt = async (callSid: string, amountCents: number, ended = false) => {
  if (!orderId) orderId = (await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-03-10", pickupDate: "2027-03-11", subtotalCents: 31000, totalCents: 31000 } as never).returning())[0].id;
  return (await db.insert(schema.phonepayAttempts).values({ orderId, callSid, amountCents, ...(ended ? { endedAt: new Date() } : {}) } as never).returning())[0];
};

describe("PA-05: same amount tries", () => {
  it("default: today (songs set = music path for every try)", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).phonePaySameAmountRoute).toBe("today");
    const mine = await attempt("CAme", 23000);
    await attempt("CAother", 23000);
    expect(await sameAmountGoesDirect("today", { callSid: "CAme", attemptId: mine.id, amountCents: 23000, earlierAmounts: [23000] })).toBe(false);
    expect(await sameAmountGoesDirect(undefined, { callSid: "CAme", attemptId: mine.id, amountCents: 23000, earlierAmounts: [23000] })).toBe(false);
  });

  it("musicOnce: only a later try of the same amount on this call goes direct", async () => {
    const t = { callSid: "CAone", attemptId: 0, amountCents: 15000 };
    expect(await sameAmountGoesDirect("musicOnce", { ...t, earlierAmounts: [] })).toBe(false);
    expect(await sameAmountGoesDirect("musicOnce", { ...t, earlierAmounts: [12000] })).toBe(false);
    expect(await sameAmountGoesDirect("musicOnce", { ...t, earlierAmounts: [15000] })).toBe(true);
  });

  it("directOpen: another caller's open try of the same amount sends this try direct; an ended one or another amount does not", async () => {
    const mine = await attempt("CAx", 31000);
    expect(await sameAmountGoesDirect("directOpen", { callSid: "CAx", attemptId: mine.id, amountCents: 31000, earlierAmounts: [] })).toBe(false);
    await attempt("CAy", 31000, true); // ended
    await attempt("CAz", 32000); // another amount
    expect(await sameAmountGoesDirect("directOpen", { callSid: "CAx", attemptId: mine.id, amountCents: 31000, earlierAmounts: [] })).toBe(false);
    await attempt("CAw", 31000);
    expect(await sameAmountGoesDirect("directOpen", { callSid: "CAx", attemptId: mine.id, amountCents: 31000, earlierAmounts: [] })).toBe(true);
  });

  it("wired before the music path choice in the card try", () => {
    const src = readFileSync("src/lib/ivr/flow.ts", "utf8");
    const i = src.indexOf("await sameAmountGoesDirect(sameAmountRoute");
    expect(i).toBeGreaterThan(0);
    expect(src.indexOf("if (musicPath && !earlier.length && (await startPayLegWithMusic")).toBeGreaterThan(i);
  });
});
