import { describe, expect, it, vi } from "vitest";

/* O26 audit sweep, Phone Line (Main, Dec 4, 2026): the music actions record who changed which song and what, and
 * setFlagChoice (behind recordingAlertChoiceAction) writes the Activity log itself. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: 7 }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));
vi.mock("@/lib/r2", async (orig) => ({ ...(await orig<typeof import("@/lib/r2")>()), r2Used: async () => 0, r2Put: async () => undefined }));
vi.mock("@/lib/notify", () => ({ sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { auditSweep } from "../scripts/audit-sweep";

const rows = (a: string) => db.select().from(schema.auditLog).where(eq(schema.auditLog.action, a));

describe("O26 Phone Line records", () => {
  it("start, finish, original saved and trash each leave a record with who, which song and what", async () => {
    const m = await import("@/app/admin/(app)/phone/music/actions");
    const t = await m.startTrackAction("Hold Song.mp3");
    await m.finishOriginalAction(t.id, { name: "Hold Song.mp3", type: "audio/mpeg", bytes: 1000, pieces: 1 });
    await m.finishTrackAction(t.id, 3, 24.4);
    const fd = new FormData();
    fd.set("id", String(t.id));
    await m.trashTrackAction(fd);
    for (const [a, what] of [["music.track_started", { name: "Hold Song" }], ["music.original_saved", { bytes: 1000 }], ["music.track_finished", { pieces: 3, durationSec: 24 }], ["music.track_trashed", { trashed: true }]] as const) {
      const [r] = await rows(a);
      expect(r, a).toMatchObject({ userId: 7, entityType: "music_track", entityId: String(t.id), after: expect.objectContaining(what) });
    }
  });

  it("setFlagChoice (the recording alert choice) writes its own Activity log line", async () => {
    await saveSetting("recordingFlags" as never, JSON.stringify([{ slot: "tech_error", source: "test", label: "Technical problem", from: "a", to: "b", at: "now" }]) as never);
    const { setFlagChoice } = await import("@/lib/recording-flags");
    expect(await setFlagChoice("tech_error", "B", 7)).toBe(true);
    const [r] = await rows("recording.alert_choice");
    expect(r).toMatchObject({ userId: 7, entityType: "recording_slot", entityId: "tech_error", after: expect.objectContaining({ choice: "B" }) });
  });

  it("the sweep no longer lists these five", () => {
    const gaps = auditSweep().filter((x) => x.changes && !x.recorded).map((x) => x.action);
    for (const a of ["startTrackAction", "finishOriginalAction", "finishTrackAction", "trashTrackAction", "recordingAlertChoiceAction"]) expect(gaps).not.toContain(a);
  });
});
