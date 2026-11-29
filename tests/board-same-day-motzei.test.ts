import { describe, expect, it, vi } from "vitest";

/* Board (website item 1, moved to the Admin session): the same-day notice used the whole Saturday as Shabbes, so a
   Motzei Shabbes booking link showed the after-hours notice while customer service was open. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { PROMPTS } from "@/lib/ivr/prompts";
import { bookingLock } from "@/lib/jewish-calendar";
import { sameDayNoticeText } from "@/lib/same-day-notice";

const OPEN = PROMPTS.same_day_notice_open.text;
const AFTER = PROMPTS.same_day_notice_after.text;

// Admin hours: customer service open Saturday night 6:00 PM to 11:59 PM (Motzei Shabbes), the case the bug hit
async function openMotzei() {
  const { defaultHours } = await import("@/lib/hours-schedule");
  const { SETTING_DEFAULTS, saveSetting } = await import("@/lib/settings");
  const h = defaultHours(SETTING_DEFAULTS as never);
  h.lines.cs.schedule.days["6"] = { closed: false, windows: [{ from: "18:00", to: "23:59" }] };
  await saveSetting("hoursSchedules", JSON.stringify(h));
}

describe("same-day notice on Saturday", () => {
  it("(Admin hours: customer service open on Motzei Shabbes)", async () => {
    await openMotzei();
  });
  it("winter: 10 AM on Shabbes is after-hours; 9 PM Motzei Shabbes is open", async () => {
    expect(await sameDayNoticeText(["2027-01-16"], new Date("2027-01-16T15:00:00Z"))).toBe(AFTER);
    expect(await sameDayNoticeText(["2027-01-16"], new Date("2027-01-17T02:00:00Z"))).toBe(OPEN);
  });
  it("summer: 10 AM on Shabbes is after-hours; 11:30 PM Motzei Shabbes is open", async () => {
    expect(await sameDayNoticeText(["2027-07-17"], new Date("2027-07-17T14:00:00Z"))).toBe(AFTER);
    expect(await sameDayNoticeText(["2027-07-17"], new Date("2027-07-18T03:30:00Z"))).toBe(OPEN);
  });
  it("Shabbes going into Yom Tov (Sat May 19, 2029): Saturday night is still closed", async () => {
    const night = new Date("2029-05-20T02:30:00Z"); // 10:30 PM EDT
    expect(bookingLock(night).locked).toBe(true);
    expect(await sameDayNoticeText(["2029-05-19"], night)).toBe(AFTER);
  });
});
