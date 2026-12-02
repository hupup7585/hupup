import { describe, expect, it, vi } from "vitest";

/* Hark's phone check on live 92d195a (Nov 30, 2026, 5:10 PM ET), B1-B3. In-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { PROMPTS, RERECORD_FROM, loadPromptOverrides, rerecordFrom } from "@/lib/ivr/prompts";
import { liveText } from "@/lib/prompt-versions";
import { reopenDay } from "@/lib/ivr/flow";

const OLD_TEXTED = "We just texted you our catalog in two separate messages. Please take a look. To go back to the main menu, press star. Thank you for calling Hup Up Attractions! Bye for now!";
const before = new Date("2026-11-29T20:00:00Z"); // saved in Admin before Abraham's 12:29 AM words

describe("B1: catalog_texted plays Abraham's approved 12:29 AM words, not the old wording saved in Admin", () => {
  it("an old saved wording and recording are not used; the Admin 'Should say' (liveText) is the code's words", async () => {
    expect(RERECORD_FROM.catalog_texted.toISOString()).toBe("2026-11-30T05:29:00.000Z");
    const [rec] = await db.insert(schema.promptRecordings).values({ promptKey: "catalog_texted", source: "upload", fileName: "old.mp3", contentType: "audio/mpeg", sizeBytes: 10, complete: true, createdAt: before } as never).returning();
    await db.insert(schema.voicePrompts).values({ key: "catalog_texted", text: OLD_TEXTED, recordingId: rec.id, audioUrl: "https://x/old.mp3", updatedAt: before } as never);
    const o = await loadPromptOverrides();
    expect(o.catalog_texted?.text ?? null).toBeNull();
    expect(o.catalog_texted?.recordingId ?? null).toBeNull();
    expect(await liveText("catalog_texted")).toBe(PROMPTS.catalog_texted.text);
    expect(PROMPTS.catalog_texted.text).toBe("We have just sent our catalog to your phone by text message! Please take a look to explore a wide variety of attractions and endless fun for your entire family.");
    // nothing is deleted: the saved row is still there
    expect((await db.select().from(schema.voicePrompts).where(eq(schema.voicePrompts.key, "catalog_texted")))[0].text).toBe(OLD_TEXTED);
  });
  it("wording the Owner approves AFTER the change is live again (Admin edits keep working)", async () => {
    await db.update(schema.voicePrompts).set({ text: "We have just sent our catalog by text.", updatedAt: new Date() }).where(eq(schema.voicePrompts.key, "catalog_texted"));
    expect(await liveText("catalog_texted")).toBe("We have just sent our catalog by text.");
  });
});

describe("B2: the closed greeting says Mutze Shabbes for an opening on Saturday evening", () => {
  it("Saturday evening = Mutze Shabbes; another day keeps its name", () => {
    expect(reopenDay(new Date("2026-12-06T01:15:00Z"))).toBe("Mutze Shabbes"); // Sat Dec 5, 8:15 PM ET
    expect(reopenDay(new Date("2026-12-07T13:00:00Z"))).toBe("Monday"); // after a Yom Tov: Monday 8 AM
    expect(reopenDay(new Date("2026-12-06T14:00:00Z"))).toBe("Sunday");
  });
  it("the spoken greeting: 'we will be open again on Mutze Shabbes at 8:15 PM', never 'Saturday'", async () => {
    const { fill } = await import("@/lib/ivr/prompts");
    const t = fill(PROMPTS.closed_shabbos_greeting.text, { day: reopenDay(new Date("2026-12-06T01:15:00Z")), time: "8:15 PM" });
    expect(t).toContain("we will be open again on Mutze Shabbes at 8:15 PM.");
    expect(t).not.toMatch(/Saturday/);
  });
  it("the Yom Tov cut-off line ('{day} night') is never used now: the closing line names the day as Mutze Shabbes on a Saturday evening", async () => {
    // since the closing line (Abraham, Dec 1, 2026, 11:35 PM ET) the cut-off plays closing_line / yt_closing_line only
    const { readFileSync } = await import("node:fs");
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).not.toContain('sp(vr, ctx, "yomtov_cutoff_saved"');
    expect(flow).toMatch(/return `\$\{reopenDay\(end\)\}\$\{long\.slice/);
  });
});

describe("B3: piece slots follow their whole line's change time", () => {
  it("mutze_delivery_lead#1 and shabbes_cutoff_part1 use the 3:01 / 3:21 PM change times", () => {
    expect(rerecordFrom("mutze_delivery_lead#1")?.toISOString()).toBe("2026-11-30T20:01:00.000Z");
    expect(rerecordFrom("shabbes_cutoff_part1")?.toISOString()).toBe("2026-11-30T20:21:00.000Z");
    expect(rerecordFrom("welcome")).toBeNull();
  });
  it("the Admin slot list does not say an old recording plays (the live voice says the new words)", async () => {
    const [rec] = await db.insert(schema.promptRecordings).values({ promptKey: "shabbes_cutoff_part1", source: "upload", fileName: "p1.mp3", contentType: "audio/mpeg", sizeBytes: 10, complete: true, createdAt: new Date("2026-11-30T19:00:00Z") } as never).returning();
    await db.insert(schema.voicePrompts).values({ key: "shabbes_cutoff_part1", recordingId: rec.id, audioUrl: "https://x/p1.mp3", updatedAt: new Date("2026-11-30T19:00:00Z") } as never);
    const { slotsWithStatus } = await import("@/lib/slot-status");
    const row = (await slotsWithStatus()).find((s) => s.key === "shabbes_cutoff_part1");
    expect(row?.playing).toBe(false);
    // a new upload after 3:21 PM plays, and the row says so
    const [fresh] = await db.insert(schema.promptRecordings).values({ promptKey: "shabbes_cutoff_part1", source: "upload", fileName: "p1new.mp3", contentType: "audio/mpeg", sizeBytes: 10, complete: true, createdAt: new Date("2026-11-30T20:40:00Z") } as never).returning();
    await db.update(schema.voicePrompts).set({ recordingId: fresh.id }).where(eq(schema.voicePrompts.key, "shabbes_cutoff_part1"));
    expect((await slotsWithStatus()).find((s) => s.key === "shabbes_cutoff_part1")?.playing).toBe(true);
  });
});
