import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";

/* M3 alternative (Owner options, Dec 3, 2026). Decision kept: Hark makes recordings outside the app. Alternative: an
   Owner Make Recording button (Google Text-to-Speech) with a preview before use. It costs money: off, and turned on
   only with the Google key and the safety check (fresh code + typed words), like the paid Google voice. No real
   network call is ever made here: every fetch is a mock. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", () => ({ requireOwner: async () => ({ userId: 1, role: "owner" }) }));
const sent: string[] = [];
vi.mock("@/lib/notify", () => ({
  sendSms: async (_to: string, text: string) => { sent.push(text); return { sent: false, dev: true }; },
  sendEmail: async () => ({ sent: false }),
}));
process.env.ADMIN_PHONE = process.env.ADMIN_PHONE || "+18455550100";

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, getSettings, saveSetting, clearSettingsCache } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { MAKE_RECORDING_OFF, makeRecordingRefusal, makeSlotRecording } from "@/lib/make-recording";
import { makeRecordingSwitchAction, makeSlotRecordingAction, confirmSlotAction } from "@/app/admin/(app)/phone/prompts/slots/actions";
import { requestSwitchCode, SENSITIVE_SWITCHES } from "@/lib/switch-guard";
import { slotsWithStatus } from "@/lib/slot-status";

const realFetch = globalThis.fetch;
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200, 1)]);
const calls: string[] = [];
const fakeFetch = (async (url: string, init: { body: string }) => {
  calls.push(String(url));
  expect(JSON.parse(init.body).input.text).toBeTruthy();
  return new Response(JSON.stringify({ audioContent: MP3.toString("base64") }), { status: 200 });
}) as unknown as typeof fetch;

describe("M3: Make Recording (paid Google voice), off by default", () => {
  beforeEach(() => {
    calls.length = 0;
    globalThis.fetch = (async () => { throw new Error("no real network call in tests"); }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    delete process.env.GOOGLE_TTS_API_KEY;
  });

  it("is off to start (today), shown in Admin and linked to the Recording text list", () => {
    expect(SETTING_DEFAULTS.makeRecordingOn).toBe(false);
    const d = configDef("makeRecordingOn")!;
    expect(d.mode).toBe("page");
    expect(d.page).toBe("/admin/phone/prompts/slots");
    expect(SENSITIVE_SWITCHES.makeRecordingOn.phrase).toBe("TURN ON MAKE RECORDING");
  });

  it("off: the action refuses and nothing is made (no call to Google)", async () => {
    expect(makeRecordingRefusal(false, { GOOGLE_TTS_API_KEY: "k" })).toBe(MAKE_RECORDING_OFF);
    const r = await makeSlotRecordingAction("main_menu");
    expect(r.ok).toBe(false);
    expect(r.message).toBe(MAKE_RECORDING_OFF);
    expect(calls).toEqual([]);
  });

  it("refuses to turn on without the Google key, and without a fresh code and the typed words", async () => {
    expect((await makeRecordingSwitchAction(true)).message).toMatch(/GOOGLE_TTS_API_KEY/);
    process.env.GOOGLE_TTS_API_KEY = "test-key";
    const r = await makeRecordingSwitchAction(true, { code: "", typed: "TURN ON MAKE RECORDING" });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Not turned on/);
    clearSettingsCache();
    expect((await getSettings()).makeRecordingOn).toBe(false);
  });

  it("on (with the code): makes the confirmed slot's recording, saved waiting for Use This One", async () => {
    process.env.GOOGLE_TTS_API_KEY = "test-key";
    const code = await requestSwitchCode(1, "makeRecordingOn");
    const on = await makeRecordingSwitchAction(true, { code: code.devCode!, typed: "TURN ON MAKE RECORDING" });
    expect(on.ok).toBe(true);
    clearSettingsCache();
    expect((await getSettings()).makeRecordingOn).toBe(true);
    // a slot not yet confirmed is refused
    const unconfirmed = await makeSlotRecording("main_menu", 1, fakeFetch);
    expect(unconfirmed.ok).toBe(false);
    expect(calls).toEqual([]);
    await confirmSlotAction("main_menu");
    const made = await makeSlotRecording("main_menu", 1, fakeFetch);
    expect(made.ok).toBe(true);
    expect(calls).toHaveLength(1);
    const id = (made as { id: number }).id;
    const [rec] = await db.select().from(schema.promptRecordings).where(eq(schema.promptRecordings.id, id));
    expect(rec.complete).toBe(true);
    expect(rec.fileName).toContain("made-with-google-voice");
    // the preview: not on the line until Use This One
    const [vp] = await db.select().from(schema.voicePrompts).where(eq(schema.voicePrompts.key, "main_menu"));
    expect(vp?.recordingId ?? null).not.toBe(id);
    expect((await slotsWithStatus()).find((x) => x.key === "main_menu")!.playing).toBe(false);
    // turning off never needs a code; then the action refuses again
    expect((await makeRecordingSwitchAction(false)).ok).toBe(true);
    clearSettingsCache();
    expect((await makeSlotRecording("main_menu", 1, fakeFetch)).ok).toBe(false);
    expect(calls).toHaveLength(1);
    await saveSetting("makeRecordingOn", false, null);
  });

  it("the button shows only while the switch is on (and the key is there)", () => {
    const page = readFileSync("src/app/admin/(app)/phone/prompts/slots/page.tsx", "utf8");
    expect(page).toContain("makeOn={settings.makeRecordingOn && Boolean(process.env.GOOGLE_TTS_API_KEY)}");
    expect(page).toContain("<MakeRecordingSwitch");
    const row = readFileSync("src/app/admin/(app)/phone/prompts/slots/SlotRow.tsx", "utf8");
    expect(row).toContain('{props.makeOn && props.status !== "waiting" && (');
    expect(readFileSync("src/app/admin/(app)/phone/prompts/slots/MakeRecordingSwitch.tsx", "utf8")).toContain('<SwitchConfirm sw="makeRecordingOn"');
  });
});
