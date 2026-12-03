import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BUSINESS_NAME, config } from "@/lib/config";

/**
 * M11 alternative (Owner options, Dec 3, 2026). The decision stays: stay under 999,000 Google voice characters, with a
 * tally kept. The tally is the setting ttsCharsUsed (Admin can correct it at any time, for example to 0 at the start of
 * a new month); every Google voice call made by the app adds its characters to it. The alert (switch ttsAlertOn, off by
 * default) sends the Owner one email when the tally passes ttsAlertPercent (90 to start) of 999,000. One email only: it
 * is sent again only after the tally has gone back under the line (corrected in Admin) and passes it again.
 */
export const TTS_LIMIT = 999_000;
/** Not a setting: the moment the alert email went out (cleared when the tally is back under the line). */
const SENT_KEY = "ttsAlertSentAt";

const num = (v: unknown, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

export function ttsAlertLine(percent: number): number {
  const p = Math.min(100, Math.max(1, Math.round(percent)));
  return Math.floor((TTS_LIMIT * p) / 100);
}

/** Add the characters of one Google voice call to the tally (no history row: the system fills it). Never throws. */
export async function addTtsChars(chars: number): Promise<void> {
  if (!(chars > 0)) return;
  try {
    const { rawSetting, writeSettingValue } = await import("@/lib/settings");
    const used = num(await rawSetting("ttsCharsUsed"), 0);
    await writeSettingValue(db, "ttsCharsUsed", String(used + chars), null);
    await checkTtsAlert();
  } catch (e) {
    console.error("[tts tally]", e);
  }
}

/** Send the one alert email when the switch is on and the tally passed the line. Returns what happened. */
export async function checkTtsAlert(): Promise<"off" | "under" | "already_sent" | "sent" | "not_sent"> {
  const { getSettings } = await import("@/lib/settings");
  const s = await getSettings();
  const used = num(s.ttsCharsUsed, 0);
  const line = ttsAlertLine(num(s.ttsAlertPercent, 90));
  const [row] = await db.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, SENT_KEY)).limit(1);
  const sent = Boolean(row?.value);
  if (used < line) {
    if (sent) await writeSent(null);
    return "under";
  }
  if (s.ttsAlertOn !== true) return "off";
  if (sent) return "already_sent";
  const to = config.adminEmail();
  if (!to) return "not_sent";
  const { sendEmail } = await import("@/lib/notify");
  const pct = Math.round((used / TTS_LIMIT) * 1000) / 10;
  const text = `The Google voice tally is at ${used.toLocaleString("en-US")} characters, ${pct}% of the ${TTS_LIMIT.toLocaleString("en-US")} limit (your alert is at ${num(s.ttsAlertPercent, 90)}%). Google charges once the free amount is used up. The tally is on Admin > Settings > All settings (Google voice characters used).`;
  const r = await sendEmail(to, `${BUSINESS_NAME} Admin: Google voice characters at ${pct}%`, text, [], {}).catch(() => ({ sent: false }));
  if (!r.sent) return "not_sent";
  await writeSent(new Date().toISOString());
  await db.insert(schema.auditLog).values({ userId: null, action: "tts.alert_sent", entityType: "settings", entityId: "ttsCharsUsed", after: { used, line } });
  return "sent";
}

async function writeSent(v: string | null) {
  await db
    .insert(schema.appSettings)
    .values({ key: SENT_KEY, value: v as never, updatedBy: null })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value: v as never, updatedAt: new Date(), updatedBy: null } });
}
