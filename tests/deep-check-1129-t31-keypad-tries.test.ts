import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 (03:00 list T31; Stripe keypad, off today): each hand-off to the keypad allows only the card
   tries left of the call's limit (Admin "tries per call"). With 1 try per call, the first decline ends the keypad (it
   allowed 3); with the default 3, nothing changes. */
const h = vi.hoisted(() => ({ handoffs: 1 }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/session", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/session")>()), getSession: async () => ({ data: { stripeHandoffs: h.handoffs } }) }));

import { firstTry, MAX_TRIES } from "@/lib/stripe-pay-voice";
import { clearSettingsCache, saveSetting } from "@/lib/settings";

const tries = async (perCall: number, handoffs: number) => {
  await saveSetting("phonePayTriesPerCall", String(perCall) as never, null);
  clearSettingsCache();
  h.handoffs = handoffs;
  const start = await firstTry("CAt31");
  return MAX_TRIES - start + 1; // card tries this hand-off allows
};

describe("T31: card tries per hand-off follow the call's limit", () => {
  it("3 per call (default): one hand-off with 3 tries, as before", async () => {
    expect(await tries(3, 1)).toBe(3);
  });
  it("1 or 2 per call: the first hand-off allows only 1 or 2", async () => {
    expect(await tries(1, 1)).toBe(1);
    expect(await tries(2, 1)).toBe(2);
  });
  it("5 per call: 3 on the first hand-off, 2 on the second", async () => {
    expect(await tries(5, 1)).toBe(3);
    expect(await tries(5, 2)).toBe(2);
  });
});
