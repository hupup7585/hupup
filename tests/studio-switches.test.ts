import { beforeEach, describe, expect, it, vi } from "vitest";

/* Recording Studio switches on the studio page (Dec 4, 2026): Owner only, only the studio's own keys, every one Off,
   and Record by Phone (costs money) asks for the safety check. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const who = vi.hoisted(() => ({ s: { userId: 1 as number | null, role: "owner" } }));
vi.mock("@/lib/auth", () => ({ requireOwner: async () => who.s, currentStaff: async () => who.s }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { SETTING_DEFAULTS, clearSettingsCache, getSettings, saveSetting } from "@/lib/settings";
import { PAID_SWITCHES } from "@/lib/feature-approvals";
import { SENSITIVE_SWITCHES } from "@/lib/switch-guard";
import { studioSwitchAction } from "@/app/admin/(app)/phone/studio/actions";

const KEYS = ["recordingStudio", "studioScheduleOn", "studioEmailApproveOn", "studioEmailUseButtonOn", "hallStableKeysOn", "studioPhoneRecordOn"];
const now = async (k: string) => { clearSettingsCache(); return ((await getSettings()) as unknown as Record<string, unknown>)[k]; };

describe("Recording Studio switches", () => {
  beforeEach(() => { who.s = { userId: 1, role: "owner" }; clearSettingsCache(); });
  it("every switch is Off to start", () => {
    for (const k of KEYS) expect((SETTING_DEFAULTS as Record<string, unknown>)[k], k).toBe(false);
  });
  it("Record by Phone is a paid, safety-checked switch", () => {
    expect(SENSITIVE_SWITCHES.studioPhoneRecordOn.phrase).toBe("TURN ON PHONE RECORDING");
    expect(Object.keys(PAID_SWITCHES)).toContain("studioPhoneRecordOn");
  });
  it("the Owner turns a free switch on and off; other keys and other roles are refused", async () => {
    expect(await studioSwitchAction("studioScheduleOn", true)).toEqual({ ok: true });
    expect(await now("studioScheduleOn")).toBe(true);
    expect(await studioSwitchAction("studioScheduleOn", false)).toEqual({ ok: true });
    expect(await now("studioScheduleOn")).toBe(false);
    expect(await studioSwitchAction("liveRefundsOn", true)).toMatchObject({ ok: false, message: "That is not a Recording Studio switch." });
    who.s = { userId: 2, role: "secretary" };
    expect(await studioSwitchAction("recordingStudio", true)).toMatchObject({ ok: false });
    expect(await now("recordingStudio")).toBe(false);
  });
  it("Record by Phone with the safety check on: refused without the code and words; turning off never asks", async () => {
    await saveSetting("sensitiveSwitchGuard" as never, true as never, null, "test");
    const r = await studioSwitchAction("studioPhoneRecordOn", true, { code: "", typed: "" });
    expect(r.ok).toBe(false);
    expect(await now("studioPhoneRecordOn")).toBe(false);
    expect(await studioSwitchAction("studioPhoneRecordOn", false)).toEqual({ ok: true });
  });
});
