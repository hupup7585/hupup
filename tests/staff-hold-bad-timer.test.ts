import { beforeAll, describe, expect, it, vi } from "vitest";

/* Phone audit (Dec 3, 2026): the staff-wait safety limit (every round of ringing plus a minute, then voicemail) read
   three timers without checking them. A stored value that is not a number made the limit "not a number", so a caller
   waiting with hold music was never let go. Now each timer is kept within its limits (a bad value = its default). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/ivr/prompts", async (orig) => ({ ...(await orig<typeof import("@/lib/ivr/prompts")>()), loadPromptOverrides: async () => ({}) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { handleVoice } from "@/lib/ivr/flow";

const call = (action: string, body: Record<string, string> = {}, q = "") =>
  handleVoice({ action, query: new URLSearchParams(q), body: { CallSid: "CAbt1", ...body }, callSid: "CAbt1", from: "+18455550620" });

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  await db.insert(schema.musicTracks).values({ name: "2 Phone Holding Music", pieces: 3, pieceSeconds: 8, complete: true });
  await saveSetting("staffHoldMusicOn", true);
  await saveSetting("ringTargets0" as never, "Office | +18455550101 | 20" as never);
});

describe("staff wait with a bad timer value", () => {
  it("a timer stored as text that is not a number still lets the caller go to voicemail after the limit", async () => {
    await saveSetting("timerStaffAccept" as never, "abc" as never);
    await saveSetting("timerStaffAcceptAgain" as never, "" as never);
    await saveSetting("timerStaffRingBeforeMusic" as never, "soon" as never);
    expect(await call("staff-hold", { QueueTime: "99999" }, "k=0")).toContain("<Leave/>");
    expect(await call("staff-hold", { QueueTime: "5" }, "k=0")).not.toContain("<Leave/>");
  });
});
