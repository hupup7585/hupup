import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Main phone session, Nov 29, 2026 (Abraham's 3:40 PM rule, part a): a line whose words changed in the system itself
 * (the shared "Bye for now!", new goodbye words, add-on lines that now say the real price) while its recording says the
 * old words is listed in the same "We need to change the following recording(s):" alert: the line itself, or the pieces
 * that took its place (its "<line>#lead" before the shared "Bye for now!"). It leaves the list once the new recordings
 * are on the line. Logged. A line whose recorded words are not known is never guessed.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { and, eq } from "drizzle-orm";
import twilio from "twilio";
import { renderToStaticMarkup } from "react-dom/server";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { recordingFlags, syncTextFlags } from "@/lib/recording-flags";
import { BYE_FULL_RECORDINGS, PROMPTS, byeLead, loadPromptOverrides, type PromptKey } from "@/lib/ivr/prompts";
import { _speakForTests } from "@/lib/ivr/flow";
import { confirmSlot } from "@/lib/slot-status";
import { saveRecordingChunk, startRecordingUpload } from "@/lib/prompt-recordings";
import { promptRecordingLink } from "@/lib/signed-link";
import RecordingFlagsBanner from "@/components/staff/RecordingFlagsBanner";

const flags = async () => recordingFlags((await getSettings()) as never).filter((f) => f.source === "text:changed");
async function upload(key: string) {
  await confirmSlot(key, null);
  const bytes = Buffer.from(`ID3hark-${key}`);
  const r = await startRecordingUpload(key, `${key}.mp3`, bytes.length, null);
  await saveRecordingChunk(r.id, 0, bytes, true, null);
  await db.insert(schema.voicePrompts).values({ key, recordingId: r.id } as never).onConflictDoUpdate({ target: schema.voicePrompts.key, set: { recordingId: r.id } });
  return r.id;
}
const spoken = async (key: PromptKey) => {
  const vr = new twilio.twiml.VoiceResponse();
  _speakForTests(vr, await loadPromptOverrides(), key);
  return vr.toString();
};
const WHOLE: PromptKey = "pay_link_sent";
const BYE = (Object.entries(PROMPTS) as [PromptKey, { text: string; vars?: string[] }][]).find(([k, d]) => !d.vars?.length && byeLead(d.text) && !BYE_FULL_RECORDINGS.includes(k) && k !== "goodbye_bye_for_now" && !k.startsWith("whole_"))![0];

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
});

describe("recordings whose words changed in the system itself", () => {
  it("a new upload keeps the words it was recorded for", async () => {
    const id = await upload(WHOLE);
    const [r] = await db.select().from(schema.promptRecordings).where(eq(schema.promptRecordings.id, id));
    expect(r.wording).toBe(PROMPTS[WHOLE].text);
    expect(await syncTextFlags()).toBe(0); // the words match: nothing to change
  });

  it("only punctuation or capitals changed: not listed", async () => {
    await db.update(schema.voicePrompts).set({ text: PROMPTS[WHOLE].text.replace("Done!", "done.") }).where(eq(schema.voicePrompts.key, WHOLE));
    await syncTextFlags();
    expect((await flags()).some((f) => f.slot === WHOLE)).toBe(false);
  });

  it("the line's words changed: listed with the old and new words; callers hear the new words, never the old recording", async () => {
    const newText = "Done! We just sent you the payment link. Please pay within the hold time. Thank you for calling Hup Up Attractions!";
    await db.update(schema.voicePrompts).set({ text: newText }).where(eq(schema.voicePrompts.key, WHOLE));
    await syncTextFlags();
    const f = (await flags()).find((x) => x.slot === WHOLE)!;
    expect(f).toMatchObject({ oldWords: PROMPTS[WHOLE].text, newWords: newText, playable: true, pieces: [WHOLE] });
    const xml = await spoken(WHOLE);
    expect(xml).toContain("Please pay within the hold time.");
    const [live] = await db.select().from(schema.voicePrompts).where(eq(schema.voicePrompts.key, WHOLE));
    expect(xml).not.toContain(promptRecordingLink(live.recordingId!));
    const html = renderToStaticMarkup((await RecordingFlagsBanner({ choices: true }))!);
    expect(html).toMatch(/We need to change the following recordings?:/);
    expect(html).toContain("Should say:");
    expect(html).not.toContain("Why:");
    expect(html).toContain("Please pay within the hold time.");
    const opened = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "recording.alert"), eq(schema.auditLog.entityId, WHOLE)));
    expect(opened.length).toBeGreaterThanOrEqual(1);
  });

  it("the new recording uploaded for it: on the line by itself, off the list (logged)", async () => {
    const [before] = await db.select().from(schema.voicePrompts).where(eq(schema.voicePrompts.key, WHOLE));
    await confirmSlot(WHOLE, null);
    const bytes = Buffer.from("ID3hark-new-words");
    const r = await startRecordingUpload(WHOLE, "new.mp3", bytes.length, null);
    expect(await saveRecordingChunk(r.id, 0, bytes, true, null)).toMatchObject({ live: true });
    const [after] = await db.select().from(schema.voicePrompts).where(eq(schema.voicePrompts.key, WHOLE));
    expect(after.recordingId).not.toBe(before.recordingId);
    await syncTextFlags();
    expect((await flags()).some((x) => x.slot === WHOLE)).toBe(false);
  });

  it(`a line ending with "Bye for now!" (${BYE}): its lead is listed to record; recorded, it leaves the list`, async () => {
    await upload(BYE); // Hark's old whole-line recording
    await syncTextFlags();
    const f = (await flags()).find((x) => x.slot === BYE)!;
    expect(f).toMatchObject({ pieces: [`${BYE}#lead`], playable: false });
    expect(f.newWords).toContain('(then the shared "Bye for now!")');
    const html = renderToStaticMarkup((await RecordingFlagsBanner({ choices: true }))!);
    expect(html).toContain(`${BYE}#lead`);
    // the lead is recorded and uploaded: on the line by itself, and the line leaves the list
    await confirmSlot(`${BYE}#lead`, null);
    const bytes = Buffer.from("ID3hark-lead");
    const r = await startRecordingUpload(`${BYE}#lead`, "lead.mp3", bytes.length, null);
    expect(await saveRecordingChunk(r.id, 0, bytes, true, null)).toMatchObject({ live: true });
    await syncTextFlags();
    expect((await flags()).some((x) => x.slot === BYE)).toBe(false);
    const cleared = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "recording.alert_cleared"), eq(schema.auditLog.entityId, BYE)));
    expect(cleared.length).toBeGreaterThanOrEqual(1);
  });

  it("decision 29: ocean_200 now says {price}; its old whole recording is listed with the pieces around the price", async () => {
    // Hark's old whole recording, made for the confirmed words of the time
    const old = "To add 200 balls for 10 dollars, press 1.";
    await db.insert(schema.recordingSlots).values({ key: "ocean_200", confirmedText: old, confirmedAt: new Date(Date.now() - 86_400_000) } as never).onConflictDoNothing();
    const [rec] = await db.insert(schema.promptRecordings).values({ promptKey: "ocean_200", source: "upload", fileName: "ocean.mp3", contentType: "audio/mpeg", sizeBytes: 3, complete: true } as never).returning();
    await db.insert(schema.voicePrompts).values({ key: "ocean_200", recordingId: rec.id } as never).onConflictDoUpdate({ target: schema.voicePrompts.key, set: { recordingId: rec.id } });
    await syncTextFlags();
    const f = (await flags()).find((x) => x.slot === "ocean_200")!;
    expect(f).toMatchObject({ oldWords: old, playable: false });
    expect(f.pieces!.length).toBeGreaterThan(0);
    expect(f.pieces!.every((k) => k.startsWith("ocean_200#"))).toBe(true);
    expect(f.newWords).toContain("To add 200 balls for");
  });

  it("an older recording whose words are not known (no confirmed text before it): never guessed", async () => {
    const key = (Object.keys(PROMPTS) as PromptKey[]).find((k) => k !== WHOLE && k !== BYE && !(PROMPTS[k] as { vars?: string[] }).vars?.length && !byeLead(PROMPTS[k].text))!;
    const [rec] = await db.insert(schema.promptRecordings).values({ promptKey: key, source: "upload", fileName: "old.mp3", contentType: "audio/mpeg", sizeBytes: 3, complete: true } as never).returning();
    await db.insert(schema.voicePrompts).values({ key, recordingId: rec.id, text: "Words nobody confirmed." } as never);
    await syncTextFlags();
    expect((await flags()).some((x) => x.slot === key)).toBe(false);
  });
});

describe("Abraham, 8:10 PM: the alert in simple English", () => {
  it("his example: second six-pack offer, a price line recorded in 2 pieces", async () => {
    const { alertView, plainName } = await import("@/components/staff/RecordingFlagsBanner");
    const f = {
      slot: "lset_maze_second_6",
      source: "text:changed",
      label: "the words of this line changed",
      from: "",
      to: "",
      at: new Date().toISOString(),
      slotLabel: "Box 25 laser offer 4. With maze: second six-pack",
      oldWords: "To add a second six-pack of laser guns for $75, press 9.",
      newWords: "To add a second six-pack of laser guns for {price}, press 9.",
      shouldSay: "To add a second six-pack of laser guns for {price}, press 9.",
      pieces: ["lset_maze_second_6#1", "lset_maze_second_6#2"],
      playable: false,
    };
    const texts = new Map([
      ["lset_maze_second_6#1", "To add a second six-pack of laser guns for"],
      ["lset_maze_second_6#2", "press 9."],
    ]);
    const v = alertView("lset_maze_second_6", [f as never], texts);
    expect(v.name).toBe("With maze: second six-pack");
    expect(v.nowSays).toBe("To add a second six-pack of laser guns for $75, press 9.");
    expect(v.shouldSay).toBe("To add a second six-pack of laser guns for {price}, press 9.");
    expect(v.pieces).toEqual(["To add a second six-pack of laser guns for", "press 9."]);
    expect(v.valueBetween).toBe("the price");
    expect(v.until).toBe("The computer voice says the parts that are not recorded yet.");
    expect(v.codes).toEqual(["lset_maze_second_6", "lset_maze_second_6#1", "lset_maze_second_6#2"]); // in Details only
    expect(plainName("Box 146: payment link sent", "x")).toBe("Payment link sent");
    expect(plainName("Whole menu: Box 12a: the categories menu (plays instead of its separate lines once a recording is chosen)", "x")).toBe("The categories menu (whole menu)");
  });
});
