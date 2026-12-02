/**
 * The Shabbos / Yom Tov times these older tests were written with (before the closing line, Abraham, Dec 1, 2026,
 * 11:35-11:46 PM ET): payments stop 15 minutes before candle lighting (= 30 before shkiah with candle lighting at 15)
 * and the link opens right at the zman (0 minutes after). Since the closing line, payments follow the phone's Admin
 * closing settings; these tests set the old values there, so they keep checking the same rules at the same times.
 * tests/closing-line-payments.test.ts checks today's defaults.
 */
export async function oldClosingTimes() {
  const { saveSetting, clearSettingsCache } = await import("@/lib/settings");
  await saveSetting("phoneClosingMinutes" as never, "30" as never, null, "test");
  await saveSetting("closingLinkOpenAfterMinutes" as never, "0" as never, null, "test");
  clearSettingsCache();
}
