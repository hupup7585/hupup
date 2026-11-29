import { describe, expect, it, vi } from "vitest";

/* Phone work board, website item 1 (Nov 29, 2026): the same-day notice on a booking link knows Shabbes by the clock, not
   the whole Saturday. Saturday Nov 28, 2026: 10:00 AM is Shabbes; 8:00 PM is after Shabbes. In-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { PROMPTS } from "@/lib/ivr/prompts";
import { sameDayNoticeText } from "@/lib/same-day-notice";
import { saveSetting } from "@/lib/settings";
import { defaultHours } from "@/lib/hours-schedule";
import { hoursDefaults } from "@/lib/business-hours";

describe("same-day notice: Saturday 10 AM vs 8 PM (board website 1)", () => {
  it("customer service open all Saturday by its schedule: 10 AM (Shabbes) after-hours version, 8 PM (after Shabbes) open version", async () => {
    const d = defaultHours(hoursDefaults());
    d.lines.cs.schedule.days["6"] = { closed: false, windows: [{ from: "09:00", to: "23:00" }] };
    await saveSetting("hoursSchedules", JSON.stringify(d));
    expect(await sameDayNoticeText(["2026-11-28"], new Date("2026-11-28T15:00:00Z"))).toBe(PROMPTS.same_day_notice_after.text); // 10:00 AM ET
    expect(await sameDayNoticeText(["2026-11-28"], new Date("2026-11-29T01:00:00Z"))).toBe(PROMPTS.same_day_notice_open.text); // 8:00 PM ET
  });
});
