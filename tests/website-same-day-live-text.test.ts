import { describe, expect, it, vi } from "vitest";

/* Pay page same-day notice: Admin's published words, the same the phone plays. In-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { PROMPTS } from "@/lib/ivr/prompts";
import { sameDayNoticeText } from "@/lib/same-day-notice";

// Wednesday Jan 13, 2027: 3:00 AM ET (customer service closed) and 12:00 PM ET (open by default)
const NIGHT = new Date("2027-01-13T08:00:00Z");
const NOON = new Date("2027-01-13T17:00:00Z");

describe("pay page same-day notice", () => {
  it("no rental day today: no notice", async () => {
    expect(await sameDayNoticeText(["2027-01-14"], NOON)).toBeNull();
  });
  it("uses the code's wording until Admin publishes one, by customer service hours", async () => {
    expect(await sameDayNoticeText(["2027-01-13"], NOON)).toBe(PROMPTS.same_day_notice_open.text);
    expect(await sameDayNoticeText(["2027-01-13"], NIGHT)).toBe(PROMPTS.same_day_notice_after.text);
  });
  it("follows Admin's published wording, like the phone", async () => {
    await db.insert(schema.voicePrompts).values({ key: "same_day_notice_open", text: "Published open words." });
    await db.insert(schema.voicePrompts).values({ key: "same_day_notice_after", text: "Published after-hours words." });
    expect(await sameDayNoticeText(["2027-01-13"], NOON)).toBe("Published open words.");
    expect(await sameDayNoticeText(["2027-01-13"], NIGHT)).toBe("Published after-hours words.");
  });
});

describe("pay page same-day notice on Motzei Shabbes (by the clock, like the phone: deep check 09:00 P16)", () => {
  // Shabbes Nov 28, 2026 is out at 5:43 PM ET (22:43 UTC)
  const SAT_NIGHT = new Date("2026-11-29T02:30:00Z"); // Sat 9:30 PM ET
  const SAT_DAY = new Date("2026-11-28T20:00:00Z"); // Sat 3:00 PM ET (Shabbes)
  const SAT_EARLY = new Date("2026-11-28T22:30:00Z"); // Sat 5:30 PM ET (Shabbes not out yet)
  it("customer service open on Saturday night: the open version once Shabbes is out; the after-hours version during Shabbes", async () => {
    await db.delete(schema.voicePrompts);
    const { defaultHours } = await import("@/lib/hours-schedule");
    const { hoursDefaults } = await import("@/lib/business-hours");
    const { saveSetting } = await import("@/lib/settings");
    const d = defaultHours(hoursDefaults());
    d.lines.cs.schedule.days["6"] = { closed: false, windows: [{ from: "17:00", to: "23:00" }] };
    await saveSetting("hoursSchedules", JSON.stringify(d));
    expect(await sameDayNoticeText(["2026-11-28"], SAT_NIGHT)).toBe(PROMPTS.same_day_notice_open.text);
    expect(await sameDayNoticeText(["2026-11-28"], SAT_EARLY)).toBe(PROMPTS.same_day_notice_after.text);
    expect(await sameDayNoticeText(["2026-11-28"], SAT_DAY)).toBe(PROMPTS.same_day_notice_after.text);
  });
  it("no Saturday-night hours (the default): the after-hours version, as before", async () => {
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("hoursSchedules", "");
    expect(await sameDayNoticeText(["2026-11-28"], SAT_NIGHT)).toBe(PROMPTS.same_day_notice_after.text);
  });
});
