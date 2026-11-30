import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30 06:00 A1 (Y6 / Z33 rest): a pay_link_sent flag saved before c4637400 with a hold of 100+ minutes
 * has newWords null; the whole "ten minutes" recording kept playing and re-saving the same value did not repair it.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));
vi.mock("@/lib/prompt-recordings", async (orig) => ({ ...(await orig<typeof import("@/lib/prompt-recordings")>()), makeGoogleRecording: async () => null }));

import { saveSetting } from "@/lib/settings";
import { flagPieces, loadPromptOverrides, PROMPTS } from "@/lib/ivr/prompts";

const MIN = "setting:phoneLinkHoldMinutes";
const oldFlag = (extra: Record<string, unknown> = {}) => ({ slot: "pay_link_sent", source: MIN, label: "Payment link hold, phone", from: "10", to: "120", fromRaw: "10", toRaw: "120", at: "2026-11-29T20:00:00Z", oldWords: PROMPTS.pay_link_sent.text, newWords: null, choice: "A", clipId: null, ...extra });
beforeEach(async () => {
  await saveSetting("phoneLinkHoldMinutes" as never, "120" as never, null, "test");
  await saveSetting("recordingValues" as never, "{}" as never, null, "test");
});

describe("A1: an old saved flag with no new words still says the real hold", () => {
  it("option A: Puck says the line with 'one hundred twenty minutes', never the whole 'ten minutes' recording", async () => {
    await saveSetting("recordingFlags" as never, JSON.stringify([oldFlag()]) as never, null, "test");
    const p = flagPieces(await loadPromptOverrides(), "pay_link_sent" as never);
    expect(p).not.toBeNull();
    const said = JSON.stringify(p);
    expect(said).toMatch(/one hundred twenty minutes/);
    expect(said).not.toMatch(/ten minutes/);
  });
  it("a flag from before Nov 29 (no oldWords, no fromRaw) uses the line's words and the made-with value 10", async () => {
    await saveSetting("recordingFlags" as never, JSON.stringify([oldFlag({ oldWords: undefined, fromRaw: undefined })]) as never, null, "test");
    const p = flagPieces(await loadPromptOverrides(), "pay_link_sent" as never);
    expect(JSON.stringify(p)).toMatch(/one hundred twenty minutes/);
  });
  it("option B: the split pieces play", async () => {
    await saveSetting("recordingFlags" as never, JSON.stringify([oldFlag({ choice: "B" })]) as never, null, "test");
    const p = flagPieces(await loadPromptOverrides(), "pay_link_sent" as never);
    expect(p && p.length).toBeGreaterThan(1);
  });
});
