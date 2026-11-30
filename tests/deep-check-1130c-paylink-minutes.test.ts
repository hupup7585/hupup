import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * pay_link_sent (Box 146, 1a3358c7): the spoken minutes must be the real phone hold (Admin "Payment link hold, phone",
 * 1 to 240 minutes). Report only: no wording is changed here.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));
vi.mock("@/lib/prompt-recordings", async (orig) => ({ ...(await orig<typeof import("@/lib/prompt-recordings")>()), makeGoogleRecording: async () => null }));

import { getSettings, linkHoldMinutes, saveSetting } from "@/lib/settings";
import { linkedValueChanged, recordingFlags } from "@/lib/recording-flags";
import { flagPieces, loadPromptOverrides } from "@/lib/ivr/prompts";

const MIN = "setting:phoneLinkHoldMinutes";
beforeEach(async () => {
  await saveSetting("recordingFlags" as never, "[]" as never, null, "test");
  await saveSetting("recordingValues" as never, "{}" as never, null, "test");
});

describe("Deep check Nov 30 (06:15 merge, item 22): pay_link_sent says the real hold", () => {
  it("hold set to 120 minutes (Admin allows up to 240): the phone must not keep saying 'ten minutes'", async () => {
    await saveSetting("phoneLinkHoldMinutes" as never, "120" as never, null, "test");
    await linkedValueChanged(MIN, "10", "120");
    expect(await linkHoldMinutes("phone")).toBe(120); // the real hold
    const f = recordingFlags((await getSettings()) as never).find((x) => x.slot === "pay_link_sent");
    expect(f).toBeTruthy(); // flagged in Admin
    const pieces = flagPieces(await loadPromptOverrides(), "pay_link_sent" as never);
    expect(pieces).not.toBeNull(); // null = the whole recording plays: "...within the next ten minutes..."
  });
});
