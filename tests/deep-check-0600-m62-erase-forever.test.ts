import { describe, expect, it, vi } from "vitest";

/* Deep check 06:00 M62 (Nov 28, 2026): phone "erase forever" removes the Twilio recording with the last copy;
   the daily 30-day clean-up never does. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const removed: string[] = [];
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => ({ recordings: (sid: string) => ({ remove: async () => void removed.push(sid) }) }) }));
vi.mock("@/lib/r2", () => ({ r2Ready: () => true, r2Delete: async () => undefined, r2Get: async () => null, r2Put: async () => null }));
vi.mock("@/lib/vm-audio", () => ({ deletePieces: async () => undefined }));
vi.mock("@/lib/notify", () => ({ sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { eraseForever, purgeOldDeleted } from "@/lib/vm-boxes";

const msg = async (v: Partial<typeof schema.voicemails.$inferInsert> = {}) => {
  const [b] = await db.insert(schema.voicemailBoxes).values({ name: "Box" }).returning();
  const [r] = await db
    .insert(schema.voicemails)
    .values({ boxId: b.id, recordingSid: `RE${Math.random().toString(36).slice(2)}`, recordingUrl: "https://api.twilio.com/x/Recordings/RE1", durationSec: 10, state: "submitted", ...v })
    .returning();
  return r;
};
const purged = async (id: number) => (await db.select().from(schema.voicemails).where(eq(schema.voicemails.id, id)))[0].purgedAt;

describe("M62: phone erase forever and the Twilio recording", () => {
  it("erasing the only copy by phone removes its Twilio recording", async () => {
    const v = await msg();
    await eraseForever(v.id, { removeRecording: true });
    expect(await purged(v.id)).not.toBeNull();
    expect(removed).toContain(v.recordingSid);
  });
  it("while a forwarded copy still plays the audio, the recording stays; it goes with the last copy", async () => {
    const orig = await msg();
    const copy = await msg({ audioOf: orig.id, recordingSid: `fwd-${orig.id}-2-1` });
    await eraseForever(orig.id, { removeRecording: true });
    expect(removed).not.toContain(orig.recordingSid);
    await eraseForever(copy.id, { removeRecording: true });
    expect(removed).toContain(orig.recordingSid);
    expect(removed.some((s) => s.startsWith("fwd-"))).toBe(false);
  });
  it("the daily 30-day clean-up erases from the Deleted list but keeps the Twilio recording", async () => {
    const v = await msg({ deletedAt: new Date(Date.now() - 31 * 86_400_000) });
    await purgeOldDeleted();
    expect(await purged(v.id)).not.toBeNull();
    expect(removed).not.toContain(v.recordingSid);
  });
});
