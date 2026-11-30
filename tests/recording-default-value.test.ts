import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Abraham, Nov 30, 2026, 10:17 PM ET (addition to his recording-change rule, final): "As long as it is not changed, use
 * the default recording." Each slot stores the value its whole recording was made with. While the Admin setting equals
 * it, the phone plays the whole recording and there is no alert; only a different value switches to the split pieces
 * (or option A) and shows "We need to change the following recording"; changing it back plays the whole recording again
 * and clears the alert. Every slot with a changing value (payment link minutes, ocean ball prices, ...).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }) }));
vi.mock("@/lib/prompt-recordings", async (orig) => ({ ...(await orig<typeof import("@/lib/prompt-recordings")>()), makeGoogleRecording: async () => null }));

import { getSettings, saveSetting } from "@/lib/settings";
import { clearRecordingFlag, linkedValueChanged, recordingFlags, recordingValues, valueKey } from "@/lib/recording-flags";
import { flagPieces, loadPromptOverrides } from "@/lib/ivr/prompts";

const MIN = "setting:phoneLinkHoldMinutes";
const flagged = async (slot = "pay_link_sent", source = MIN) => recordingFlags((await getSettings()) as never).some((f) => f.slot === slot && f.source === source);
const made = async () => recordingValues((await getSettings()) as never);
const playsWhole = async (slot = "pay_link_sent") => flagPieces(await loadPromptOverrides(), slot as never) === null;

beforeEach(async () => {
  await saveSetting("recordingFlags" as never, "[]" as never, null, "test");
  await saveSetting("recordingValues" as never, "{}" as never, null, "test");
});

describe("10:17 PM rule: the whole recording plays while the setting equals the value it was made with", () => {
  it("unchanged (10 minutes, the recording says ten): whole recording, no alert", async () => {
    await linkedValueChanged(MIN, "10", "10");
    expect(await flagged()).toBe(false);
    expect(await playsWhole()).toBe(true);
  });

  it("changed to 25: alert and the new words play; back to 10: whole recording again, alert cleared", async () => {
    await linkedValueChanged(MIN, "10", "25");
    expect(await flagged()).toBe(true);
    expect((await made())[valueKey("pay_link_sent", MIN)]).toBe("10"); // the value the whole recording was made with
    expect(await playsWhole()).toBe(false);
    const f = recordingFlags((await getSettings()) as never).find((x) => x.slot === "pay_link_sent")!;
    expect(f.newWords).toContain("within the next twenty five minutes");
    await linkedValueChanged(MIN, "25", "15"); // still different: still the alert, with the newest value
    expect(recordingFlags((await getSettings()) as never).find((x) => x.slot === "pay_link_sent")!.newWords).toContain("fifteen minutes");
    await linkedValueChanged(MIN, "15", "10"); // back to the recorded value
    expect(await flagged()).toBe(false);
    expect(await playsWhole()).toBe(true);
  });

  it("the stored value wins: a recording made with 15 has no alert at 15 and gets one at 10", async () => {
    await saveSetting("recordingValues" as never, JSON.stringify({ [valueKey("pay_link_sent", MIN)]: "15" }) as never, null, "test");
    await linkedValueChanged(MIN, "10", "15");
    expect(await flagged()).toBe(false);
    expect(await playsWhole()).toBe(true);
    await linkedValueChanged(MIN, "15", "10");
    expect(await flagged()).toBe(true);
  });

  it("a new recording put on the line at the new value becomes the stored value", async () => {
    await linkedValueChanged(MIN, "10", "20");
    await clearRecordingFlag("pay_link_sent", null, null);
    expect((await made())[valueKey("pay_link_sent", MIN)]).toBe("20");
    expect(await flagged()).toBe(false);
    await linkedValueChanged(MIN, "20", "10"); // the new recording says twenty: 10 is now a change
    expect(await flagged()).toBe(true);
    await linkedValueChanged(MIN, "10", "20");
    expect(await flagged()).toBe(false);
  });

  it("prices too: 200 ocean balls at the recorded $10 plays whole; $12 alerts; back to $10 clears", async () => {
    const SRC = "product:Ocean balls:1";
    await linkedValueChanged(SRC, "1000", "1200");
    expect(await flagged("ocean_balls", SRC)).toBe(true);
    expect((await made())[valueKey("ocean_balls", SRC)]).toBe("1000");
    await linkedValueChanged(SRC, "1200", "1000");
    expect(await flagged("ocean_balls", SRC)).toBe(false);
    expect(await playsWhole("ocean_balls")).toBe(true);
  });
});
