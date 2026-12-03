import { describe, expect, it, vi, beforeEach } from "vitest";

/* M11 alternative (Owner options, Dec 3, 2026). Decision kept: stay under 999,000 Google voice characters, tally kept.
   No tally existed in code: added as an Admin-editable setting that every Google voice call adds to. Alternative: an
   alert at a chosen percent (default 90, switch off): one email to the Owner when the tally passes it. Email and the
   Google voice are mocks; no network. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const emails: { to: string; subject: string; text: string }[] = [];
vi.mock("@/lib/notify", () => ({
  sendEmail: async (to: string, subject: string, text: string) => { emails.push({ to, subject, text }); return { sent: true }; },
  sendSms: async () => ({ sent: false }),
}));
process.env.ADMIN_EMAIL = "owner@example.com";

import { SETTING_DEFAULTS, getSettings, saveSetting, clearSettingsCache } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { saveDraft, publishDraft } from "@/lib/config-versions";
import { TTS_LIMIT, addTtsChars, checkTtsAlert, ttsAlertLine } from "@/lib/tts-tally";
import { synthesize } from "@/lib/prompt-recordings";

const set = async (k: "ttsCharsUsed" | "ttsAlertPercent", v: string) => { await saveSetting(k, v, null); clearSettingsCache(); };
const on = async (v: boolean) => { await saveSetting("ttsAlertOn", v, null); clearSettingsCache(); };
const used = async () => { clearSettingsCache(); return Number((await getSettings()).ttsCharsUsed); };

describe("M11: Google voice tally and alert", () => {
  beforeEach(() => { emails.length = 0; });

  it("starts as today: tally 0, alert off at 90 percent, all shown and editable in Admin", () => {
    expect(SETTING_DEFAULTS.ttsCharsUsed).toBe("0");
    expect(SETTING_DEFAULTS.ttsAlertOn).toBe(false);
    expect(SETTING_DEFAULTS.ttsAlertPercent).toBe("90");
    for (const k of ["ttsCharsUsed", "ttsAlertOn", "ttsAlertPercent"]) expect(configDef(k)!.mode, k).toBe("edit");
    expect(TTS_LIMIT).toBe(999_000);
    expect(ttsAlertLine(90)).toBe(899_100);
  });

  it("every Google voice call adds its characters to the tally (mocked Google)", async () => {
    process.env.GOOGLE_TTS_API_KEY = "test-key";
    const fake = (async () => new Response(JSON.stringify({ audioContent: Buffer.from("ID3abc").toString("base64") }), { status: 200 })) as unknown as typeof fetch;
    const before = await used();
    await synthesize("Hello there", "en-US-Chirp3-HD-Puck", fake);
    expect(await used()).toBe(before + "Hello there".length);
    delete process.env.GOOGLE_TTS_API_KEY;
  });

  it("off: no email even far over the line", async () => {
    await on(false);
    await set("ttsCharsUsed", "950000");
    expect(await checkTtsAlert()).toBe("off");
    await addTtsChars(10);
    expect(emails).toEqual([]);
  });

  it("on: one email when the tally passes the line, never twice; again only after it is brought back under", async () => {
    await set("ttsCharsUsed", "899000");
    await on(true);
    expect(await checkTtsAlert()).toBe("under");
    await addTtsChars(99); // 899,099: still under 899,100
    expect(emails).toHaveLength(0);
    await addTtsChars(1); // 899,100: passes
    expect(emails).toHaveLength(1);
    expect(emails[0].to).toBe("owner@example.com");
    expect(emails[0].subject).toContain("Hup Up Attractions Admin");
    expect(emails[0].text).toContain("899,100");
    await addTtsChars(500);
    expect(await checkTtsAlert()).toBe("already_sent");
    expect(emails).toHaveLength(1);
    // the Owner corrects the tally for a new month (All settings), then it passes again
    const d = await saveDraft("ttsCharsUsed", "0", null, "new month");
    await publishDraft("ttsCharsUsed", d.id, null);
    await set("ttsCharsUsed", "899200");
    expect(await checkTtsAlert()).toBe("sent");
    expect(emails).toHaveLength(2);
  });

  it("a chosen percent: saving a line the tally already passed sends the email at once", async () => {
    await set("ttsCharsUsed", "0");
    await checkTtsAlert();
    await set("ttsCharsUsed", "600000");
    const d = await saveDraft("ttsAlertPercent", "50", null, "earlier warning");
    await publishDraft("ttsAlertPercent", d.id, null);
    expect(emails).toHaveLength(1);
    expect(emails[0].text).toContain("your alert is at 50%");
    await on(false);
    await set("ttsAlertPercent", "90");
  });
});
